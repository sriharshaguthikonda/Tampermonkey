[CmdletBinding()]
param(
    [switch]$Install,
    [switch]$ChatGPTOrigins,
    [ValidateScript({
        if ($_ -notmatch '^[0-9]+$' -or [int]$_ -gt 1440) {
            throw 'IdleMinutes must be a whole number from 0 to 1440.'
        }
        $true
    })]
    $IdleMinutes = 10,
    [ValidateScript({
        if ($_ -notmatch '^[0-9]+$' -or [int]$_ -lt 1 -or [int]$_ -gt 64) {
            throw 'Threads must be a whole number from 1 to 64.'
        }
        $true
    })]
    $Threads = 16
)
$ErrorActionPreference = 'Stop'
$idleMs = [int]$IdleMinutes * 60000
$idleMessage = if ($idleMs -eq 0) {
    'The model stays loaded after first use.'
} else {
    "The model unloads after $IdleMinutes idle minute(s) and reloads on the next request."
}
$root = Join-Path $env:LOCALAPPDATA 'TTSReader\Reverb'
$zip = Join-Path $root 'audio-v0.9.9-bin-windows-x64-cpu.zip'
$model = Join-Path $root 'reverb-tts-q8_0.gguf'
$runtime = Join-Path $root 'audio-0.9.9'
$exe = Join-Path $runtime 'audiocpp_server.exe'
$zipHash = 'a1c073ad7432b6be30cea5c0067faeb474f53464fcc0bbc9a615c4bb1debfd52'
$modelHash = '92edeef00d611151fccf6231e640f9029529d3058b447952ef0a3a58c8100b0e'
function Check-Hash($path, $expected) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf) -or (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $expected) { throw "Missing or hash mismatch: $path" }
}
if ($Install) {
    New-Item -ItemType Directory -Path $root -Force | Out-Null
    foreach ($item in @(
        @{Path=$zip; Url='https://github.com/0xShug0/audio.cpp/releases/download/v0.9.9/audio-v0.9.9-bin-windows-x64-cpu.zip'; Hash=$zipHash},
        @{Path=$model; Url='https://huggingface.co/JRufer/Reverb-TTS-GGUF/resolve/180f437fe7970f1cb2a5e09bea4c168ee67899e0/reverb-tts-q8_0.gguf'; Hash=$modelHash}
    )) {
        if (-not (Test-Path -LiteralPath $item.Path)) {
            $temp = $item.Path + '.' + [guid]::NewGuid().ToString('N') + '.download'
            try { Invoke-WebRequest -Uri $item.Url -OutFile $temp; Check-Hash $temp $item.Hash; Move-Item -LiteralPath $temp -Destination $item.Path }
            finally { if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp } }
        }
        Check-Hash $item.Path $item.Hash
    }
    if (-not (Test-Path -LiteralPath $runtime)) {
        Expand-Archive -LiteralPath $zip -DestinationPath $runtime
    }
}
Check-Hash $zip $zipHash
Check-Hash $model $modelHash
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    foreach ($entry in $archive.Entries | Where-Object { $_.Name -match '\.(exe|dll)$' }) {
        $installed = Join-Path $runtime $entry.FullName
        if (-not (Test-Path -LiteralPath $installed -PathType Leaf)) { throw "Missing runtime file: $installed" }
        $sha = [Security.Cryptography.SHA256]::Create()
        $stream = $entry.Open()
        try { $expected = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '') }
        finally { $stream.Dispose(); $sha.Dispose() }
        Check-Hash $installed $expected
    }
} finally { $archive.Dispose() }
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw "Missing server: $exe" }
if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains 17864) {
    Write-Host "Port 17864 is already in use. Requested settings ($Threads CPU threads, $IdleMinutes idle minutes) were not applied."
    Write-Host 'Stop the confirmed Reverb instance and restart with -Threads and -IdleMinutes to change settings. Use 0 idle minutes to keep the model loaded.'
    return
}
$configName = 'reverb-' + [guid]::NewGuid().ToString('N') + '.json'
$configPath = Join-Path $root $configName
$config = @{
    lazy_load = $true
    models = @(@{
        id = 'reverb'
        family = 'reverb'
        task = 'tts'
        mode = 'offline'
        path = 'reverb-tts-q8_0.gguf'
    })
}
$configBytes = [Text.Encoding]::UTF8.GetBytes(($config | ConvertTo-Json -Depth 4))
$argsList = @(
    '--config', $configName, '--backend', 'cpu', '--threads', [string][int]$Threads,
    '--host', '127.0.0.1', '--port', '17864', '--no-ui', '--idle-unload-ms', [string]$idleMs
)
if ($ChatGPTOrigins) { $argsList += @('--cors-origins', 'https://chatgpt.com,https://chat.openai.com') }
$file = [IO.File]::Open($configPath, [IO.FileMode]::CreateNew)
try {
    try { $file.Write($configBytes, 0, $configBytes.Length) }
    finally { $file.Dispose() }
    $server = Start-Process -FilePath $exe -ArgumentList $argsList -WorkingDirectory $root -WindowStyle Hidden -PassThru
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if ($server.HasExited) { throw "Reverb server exited with code $($server.ExitCode)." }
        try {
            $health = Invoke-RestMethod -Uri 'http://127.0.0.1:17864/health' -TimeoutSec 1 -MaximumRedirection 0
            if ($health.status -eq 'ok' -and $health.backend -eq 'cpu' -and $health.version -eq '0.9.9') {
                $models = Invoke-RestMethod -Uri 'http://127.0.0.1:17864/v1/models' -TimeoutSec 1 -MaximumRedirection 0
                if ($models.data.id -contains 'reverb' -and !$server.HasExited) {
                    Write-Host "Reverb ready on 127.0.0.1:17864 (PID $($server.Id), $Threads CPU threads). The first request loads the model."
                    Write-Host "$idleMessage Restart the server to change -IdleMinutes or -Threads."
                    return
                }
            }
        } catch { # The listener may still be starting.
        }
        Start-Sleep -Milliseconds 250
    }
    if (!$server.HasExited) { $server.Kill() }
    throw 'Reverb failed its startup health or model check.'
} finally {
    Remove-Item -LiteralPath $configPath
}
