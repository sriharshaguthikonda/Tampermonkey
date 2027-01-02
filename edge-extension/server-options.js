// The server editor saves independently of the synchronized site profile.
document.addEventListener('DOMContentLoaded', () => {
    'use strict';
    const S = globalThis.TTSServers;
    const field = name => document.getElementById('tts' + name);
    const controls = document.querySelectorAll('#servers input, #servers select, #servers textarea, #servers button');
    const saved = field('Connection');
    const status = message => { field('Result').textContent = message; };
    let rows = [];
    let preview;
    let previewAudio;
    let previewUrl;
    function stopPreview() {
        preview?.close().catch(() => {});
        preview = null;
        if (previewAudio) {
            previewAudio.onended = null;
            previewAudio.pause();
            previewAudio.removeAttribute('src');
            previewAudio.load();
            previewAudio = null;
        }
        if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    }
    const selected = () => rows.find(row => row.id === saved.value);
    const preset = () => S.presets[field('Preset').value];

    function updateControls() {
        field('ReverbSettings').hidden = field('Preset').value !== 'reverb';
        field('Key').disabled = field('Auth').value === 'none';
        field('Rate').disabled = field('Format').value !== 'pcm';
        field('Delete').disabled = !selected();
        field('Model').disabled = !field('Template').value.includes('"$model"');
        field('Key').placeholder = selected()?.key ? 'Saved for this endpoint' : '';
        field('Save').textContent = selected() ? 'Update server' : 'Save server';
    }

    function fill(record) {
        const p = preset();
        field('Model').value = record?.model ?? p.model ?? '';
        field('List').value = record?.list ?? p.list;
        field('Voices').value = record?.voices.join('\n') ?? p.voice;
        field('Template').value = record?.template ?? JSON.stringify(p.body, null, 2);
        field('Format').value = record?.format ?? p.format ?? (p.pcm ? 'pcm' : 'audio');
        field('Rate').value = record?.rate || 24000;
        updateControls();
    }

    function load() {
        const record = selected();
        field('Preset').value = record?.preset || 'openai';
        field('Name').value = record?.name || '';
        field('Url').value = record?.url || '';
        field('Auth').value = record?.auth || 'none';
        field('Key').value = '';
        fill(record);
        status(record ? 'Updating replaces this server. Choose its voice again after saving.' : '');
    }

    async function refresh(id = '') {
        rows = await S.records();
        saved.replaceChildren(new Option('Add a server…', ''));
        for (const row of rows) saved.add(new Option(row.name, row.id));
        saved.value = id;
        load();
    }

    function speechUrl() {
        const url = new URL(S.endpoint(field('Url').value.trim()));
        const path = preset().path;
        if (path && url.pathname === '/') url.pathname = path;
        if (path.startsWith('/v1/') && /^\/v1\/?$/.test(url.pathname)) url.pathname = path;
        return url.href;
    }

    function draft(discovery) {
        const url = speechUrl();
        field('Url').value = url;
        const previous = selected();
        const auth = field('Auth').value;
        const list = field('List').value.trim();
        const reuse = previous?.url === url && previous.auth === auth && previous.list === list;
        const record = {
            id: crypto.randomUUID(), name: field('Name').value.trim() || new URL(url).host,
            url, list, auth, key: auth === 'none' ? '' : field('Key').value.trim() || (reuse ? previous.key : ''),
            preset: field('Preset').value, model: field('Model').value.trim(),
            voices: S.voices(field('Voices').value.split(/\r?\n/)),
            template: field('Template').value, format: field('Format').value, rate: Number(field('Rate').value)
        };
        S.validate(record, discovery);
        return record;
    }

    async function allow(record) {
        const { hostname } = new URL(record.url);
        if (['127.0.0.1', 'localhost'].includes(hostname)) return;
        if (!await chrome.permissions.request(S.permission(record.url))) throw new Error('Host access declined. Nothing sent or saved.');
    }

    const reverbSettingsKey = 'ttsReverbLaunch';
    const allowedIdle = [0, 1, 5, 10, 30, 60];
    const allowedThreads = [4, 8, 12, 16];
    let launchEdited = false;
    function reverbValues() {
        const idle = Number(field('ReverbIdle').value);
        const threads = Number(field('ReverbThreads').value);
        return {idle: allowedIdle.includes(idle) ? idle : 10,
            threads: allowedThreads.includes(threads) ? threads : 16,
            origins: field('ReverbOrigins').checked === true};
    }
    function updateReverbCommand() {
        const v = reverbValues();
        field('ReverbCommand').value = `pwsh -File .\\native-host\\start-reverb.ps1 -IdleMinutes ${v.idle} -Threads ${v.threads}` +
            (v.origins ? ' -ChatGPTOrigins' : '');
    }
    for (const name of ['ReverbIdle', 'ReverbThreads', 'ReverbOrigins']) {
        field(name).addEventListener('change', () => {
            launchEdited = true;
            updateReverbCommand();
            chrome.storage.local.set({[reverbSettingsKey]:reverbValues()}).catch(() => {
                field('ReverbStatus').textContent = 'Could not save launch settings.';
            });
        });
    }
    updateReverbCommand();
    chrome.storage.local.get(reverbSettingsKey).then(items => {
        if (launchEdited) return;
        const v = items[reverbSettingsKey] || {};
        field('ReverbIdle').value = String(allowedIdle.includes(v.idle) ? v.idle : 10);
        field('ReverbThreads').value = String(allowedThreads.includes(v.threads) ? v.threads : 16);
        field('ReverbOrigins').checked = v.origins === true;
        updateReverbCommand();
    }).catch(() => { field('ReverbStatus').textContent = 'Could not load launch settings.'; });
    field('ReverbCheck').addEventListener('click', async () => {
        const output = field('ReverbStatus');
        output.textContent = 'Checking…';
        try {
            await allow({url:'http://127.0.0.1:17864/v1/models'});
            const response = await fetch('http://127.0.0.1:17864/v1/models', {
                signal:AbortSignal.timeout(3000), credentials:'omit', redirect:'error', cache:'no-store', referrerPolicy:'no-referrer'
            });
            if (!response.ok) throw new Error('offline');
            const data = await response.json();
            const model = Array.isArray(data.data) && data.data.find(row => row?.id === 'reverb' && row.family === 'reverb');
            output.textContent = model?.loaded === true ? 'Model loaded.' : model?.loaded === false ? 'Model idle (unloaded).' : 'Model status unavailable.';
        } catch { output.textContent = 'Server offline or status unavailable.'; }
    });

    async function save(record) {
        const removed = saved.value;
        if (record && rows.some(row => row.id !== removed && row.name.toLowerCase() === record.name.toLowerCase())) {
            throw new Error('Use a different name for each server.');
        }
        await S.records(removed, record);
        await chrome.storage.local.set({ttsServerChange:{removed, added:record?.id || ''}});
        await refresh(record?.id);
        status(record ? 'Server saved. Choose its voice under Voice & audio for each site profile you want to use.'
            : 'Server deleted. Choose a replacement for any profile that used it.');
    }

    async function test(record) {
        const start = performance.now();
        if (record.preset === 'reverb') {
            const audio = await S.speak(record, record.voices[0], 'The quick brown fox jumps over the lazy dog.',
                1, AbortSignal.timeout(60000));
            previewUrl = URL.createObjectURL(new Blob([audio.bytes], {type:'audio/wav'}));
            previewAudio = new Audio(previewUrl);
            previewAudio.preservesPitch = true;
            previewAudio.defaultPlaybackRate = Math.max(.5, Math.min(2.25, Number(document.getElementById('speechRate').value) || 1));
            previewAudio.playbackRate = previewAudio.defaultPlaybackRate;
            previewAudio.onended = stopPreview;
            await previewAudio.play();
            status('Playing '+ record.voices[0] + ' · ready in ' + Math.round(performance.now() - start) + ' ms. Test did not change your settings.');
            return;
        }
        preview = new AudioContext();
        await preview.resume();
        const speed = Math.max(.5, Math.min(2, Number(document.getElementById('speechRate').value) || 1));
        const audio = await S.speak(record, record.voices[0], 'The quick brown fox jumps over the lazy dog.',
            speed, AbortSignal.timeout(12000));
        let buffer;
        if (audio.encoded) {
            buffer = await preview.decodeAudioData(audio.bytes.buffer)
                .catch(() => { throw new Error('Cannot decode the reply. Check the response audio setting.'); });
        } else {
            const samples = new DataView(audio.bytes.buffer);
            buffer = preview.createBuffer(1, audio.bytes.length / 2, audio.sampleRate);
            const channel = buffer.getChannelData(0);
            for (let i = 0; i < channel.length; i++) channel[i] = samples.getInt16(i * 2, true) / 32768;
        }
        const source = preview.createBufferSource();
        source.buffer = buffer;
        source.connect(preview.destination);
        source.start();
        status('Playing ' + record.voices[0] + ' · ' + buffer.duration.toFixed(2) + ' s of audio · ready in ' +
            Math.round(performance.now() - start) + ' ms. Test did not change your settings.');
    }

    function action(name, run) {
        field(name).addEventListener('click', async () => {
            for (const el of controls) el.disabled = true;
            status('Working…');
            stopPreview();
            try {
                if (name === 'Delete') {
                    if (selected() && confirm('Delete this server and its saved key?')) await save(null);
                    else status('Kept this server.');
                    return;
                }
                const record = draft(name === 'Discover');
                await allow(record);
                await run(record);
            } catch (error) {
                stopPreview();
                status(error.name === 'TimeoutError' ? 'Timed out. Check that the server is running.' : error.message);
            } finally {
                for (const el of controls) el.disabled = false;
                updateControls();
            }
        });
    }

    saved.addEventListener('change', load);
    field('Preset').addEventListener('change', () => {
        const p = preset();
        let origin = '';
        try { origin = new URL(field('Url').value).origin; } catch {}
        if (Object.values(S.presets).some(item => item.origin === origin)) origin = '';
        field('Url').value = p.defaultUrl || (p.origin || origin ? (p.origin || origin) + p.path : '');
        field('Auth').value = p.auth || 'none';
        field('Key').value = '';
        fill();
        if (p.origin) status('Check the cloud destination before testing. Your provider may charge for requests.');
    });
    field('Url').addEventListener('input', () => { field('Key').value = ''; });
    field('Auth').addEventListener('change', () => { field('Key').value = ''; updateControls(); });
    field('Format').addEventListener('change', updateControls);
    field('Template').addEventListener('input', updateControls);
    document.getElementById('servers').addEventListener('input', event => {
        if (!field('ReverbSettings').contains(event.target)) status('Unsaved server settings.');
    });
    field('Choose').addEventListener('click', event => {
        event.preventDefault();
        document.getElementById('clearSearch')?.click();
        document.querySelector('#toc a[href="#audio"]').click();
        document.getElementById('voiceUri').focus({preventScroll:true});
    });
    action('Discover', async record => {
        const ids = await S.request(record, AbortSignal.timeout(8000));
        field('Voices').value = ids.join('\n');
        status('Loaded ' + ids.length + ' voices. Save the server to use them.');
    });
    action('Save', save);
    action('Delete');
    action('Test', test);
    refresh().catch(() => status('Cannot read local servers. Reload Options to try again.'));
}, {once:true});
