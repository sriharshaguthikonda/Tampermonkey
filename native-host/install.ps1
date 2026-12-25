[CmdletBinding()]
param(
    [string[]]$ExtensionId = @(),
    [ValidateSet('Edge','Chrome','Both')][string]$Browser = 'Edge',
    [switch]$Uninstall,
    [switch]$BuildOnly
)
$ErrorActionPreference = 'Stop'
$name = 'com.chatgptttsreader.coordinator'
$root = Join-Path $env:LOCALAPPDATA 'TTSReader\Native'
$hostFile = Join-Path $root 'TtsHost.exe'
$b = Join-Path $PSScriptRoot 'bin'
$exe = Join-Path $b 'TtsHost.exe'
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$keys = @{
    Edge = 'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts'
    Chrome = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts'
}
$utf8 = New-Object System.Text.UTF8Encoding($false)
if ($BuildOnly -and $Uninstall) { throw 'Choose one operation.' }
if (!$BuildOnly -and !$Uninstall -and !$ExtensionId.Count) { throw 'Pass the extension ID shown in the reader options.' }
foreach ($id in $ExtensionId) {
    if ($id -cnotmatch '\A[a-p]{32}\z') { throw 'Expected a Chromium extension ID.' }
}
if (!$Uninstall) {
    if (!(Test-Path -LiteralPath $csc)) { throw 'Install .NET Framework 4.8 for 64-bit Windows, or choose Independent mode.' }
    $src = @('Program.cs','Transport.cs','Broker.cs','Hub.cs','Policy.cs') | ForEach-Object { Join-Path $PSScriptRoot $_ }
    $sourceHashes = ($src | ForEach-Object { (Get-FileHash -LiteralPath $_).Hash }) -join ','
    New-Item -ItemType Directory -Force -Path $b | Out-Null
    & $csc /nologo /target:exe /optimize+ /r:System.Web.Extensions.dll "/out:$exe" $src
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $exe)) { throw "Compilation failed with exit code $LASTEXITCODE" }
    $hash = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
    if ($BuildOnly) { Write-Output "Built $exe SHA256 $hash"; return }
}
$browsers = if ($Browser -eq 'Both') { 'Edge','Chrome' } else { $Browser }
$plans = foreach ($x in $browsers) {
    $manifest = Join-Path $root "$x.json"
    $key = Join-Path $keys[$x] $name
    $origins = @()
    if (Test-Path -LiteralPath $key) {
        $current = Get-Item -LiteralPath $key
        if ($current.GetValue('') -ne $manifest -or $current.SubKeyCount -or $current.ValueCount -ne 1) {
            throw "Unrelated registration at $key"
        }
    }
    if (Test-Path -LiteralPath $manifest) {
        $old = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($old.name -ne $name -or $old.path -ne $hostFile) { throw "Unrelated manifest at $manifest" }
        $origins = @($old.allowed_origins)
        foreach ($origin in $origins) {
            if ($origin -cnotmatch '\Achrome-extension://[a-p]{32}/\z') { throw 'Unexpected extension origin.' }
        }
    }
    [PSCustomObject]@{Key=$key; Manifest=$manifest; Origins=$origins}
}
$receipt = Join-Path $root 'install-receipt.txt'
if ($Uninstall) {
    foreach ($p in $plans) {
        if (Test-Path -LiteralPath $p.Key) { Remove-Item -LiteralPath $p.Key }
        if (Test-Path -LiteralPath $p.Manifest) { Remove-Item -LiteralPath $p.Manifest }
    }
    if (!(Test-Path -LiteralPath "$root\Edge.json") -and !(Test-Path -LiteralPath "$root\Chrome.json") -and
        (Test-Path -LiteralPath $receipt) -and (Test-Path -LiteralPath $hostFile) -and
        ((Get-Content -LiteralPath $receipt -First 1) -eq (Get-FileHash -LiteralPath $hostFile).Hash)) {
        Remove-Item -LiteralPath $hostFile
        Remove-Item -LiteralPath $receipt
    }
    Write-Output 'Unregistered. Reading state preserved.'
    return
}
New-Item -ItemType Directory -Force -Path $root | Out-Null
if ((Test-Path -LiteralPath $hostFile) -and (!(Test-Path -LiteralPath $receipt) -or
    ((Get-Content -LiteralPath $receipt -First 1) -ne (Get-FileHash -LiteralPath $hostFile).Hash))) {
    throw "Unexpected existing binary at $hostFile"
}
# Framework csc emits a different binary on each build. An unchanged install
# can add a new allowed origin without replacing the running executable.
if ((Test-Path -LiteralPath $hostFile) -and (@(Get-Content -LiteralPath $receipt)[1] -eq $sourceHashes)) {
    $hash = (Get-FileHash -LiteralPath $hostFile).Hash
} else {
    try { Copy-Item -LiteralPath $exe -Destination $hostFile -Force }
    catch { throw "Cannot update $hostFile. Close readers, wait 30 seconds and retry. $_" }
    if ((Get-FileHash -LiteralPath $hostFile).Hash -ne $hash) { throw 'Host copy failed verification.' }
    [IO.File]::WriteAllLines($receipt,[string[]]@($hash,$sourceHashes),$utf8)
}
$new = @($ExtensionId | ForEach-Object { "chrome-extension://$_/" })
foreach ($p in $plans) {
    $all = @($p.Origins + $new | Select-Object -Unique)
    $json = @{name=$name;description='TTS Reader playback coordinator';type='stdio';path=$hostFile;allowed_origins=$all} | ConvertTo-Json
    $temp = $p.Manifest + [guid]::NewGuid().ToString('N') + '.tmp'
    [IO.File]::WriteAllText($temp,$json,$utf8)
    if (Test-Path -LiteralPath $p.Manifest) {
        $backup = $temp + '.bak'
        [IO.File]::Replace($temp,$p.Manifest,$backup)
        Remove-Item -LiteralPath $backup
    }
    else { [IO.File]::Move($temp,$p.Manifest) }
    if (!(Test-Path -LiteralPath $p.Key)) { New-Item -Path $p.Key -Force | Out-Null }
    Set-Item -LiteralPath $p.Key -Value $p.Manifest
}
Write-Output "Installed $name for $Browser SHA256 $hash"
