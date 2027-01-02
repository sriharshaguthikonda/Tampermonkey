// Loaded only by Options and the MV3 worker. Keep keys out of content-accessible storage.
(() => {
    'use strict';

    const prefix = 'custom/';
    const presets = {
        openai: {
            path: '/v1/audio/speech', list: '/v1/audio/voices', model: 'tts-1', voice: 'alloy',
            body: { model: '$model', input: '$text', voice: '$voice', speed: '$speed', response_format: 'wav' }
        },
        reverb: {
            defaultUrl: 'http://127.0.0.1:17864/v1/audio/speech', path: '/v1/audio/speech', list: '',
            model: 'reverb', voice: 'en_female_narrator\nen_male_narrator_1',
            body: { model: '$model', input: '$text', voice: '$voice', speed: 1, response_format: 'wav' }
        },
        kokoro: {
            path: '/v1/audio/speech', list: '/v1/audio/voices', model: 'kokoro', voice: 'af_heart',
            body: { model: '$model', input: '$text', voice: '$voice', speed: '$speed', response_format: 'wav' }
        },
        piper: {
            path: '/synthesize', list: '/voices', voice: '',
            body: { text: '$text', voice: '$voice', length_scale: '$lengthScale' }
        },
        phonon: {
            path: '/v1/audio/speech', list: '/v1/audio/voices', voice: 'Zoey',
            body: { input: '$text', voice: '$voice', response_format: 'wav' }
        },
        eleven: {
            origin: 'https://api.elevenlabs.io', path: '/v1/text-to-speech/$voice',
            list: '/v2/voices', model: 'eleven_multilingual_v2', voice: '', auth: 'xi-api-key',
            body: { text: '$text', model_id: '$model' }
        },
        google: {
            origin: 'https://texttospeech.googleapis.com', path: '/v1/text:synthesize',
            list: '/v1/voices', voice: 'en-US-Neural2-F', auth: 'bearer', format: 'json',
            body: { input: {text:'$text'}, voice: {languageCode:'en-US', name:'$voice'},
                audioConfig: {audioEncoding:'MP3', speakingRate:'$speed'} }
        },
        reader: {
            path: '/v1/tts', list: '/v1/voices', voice: '', pcm: true,
            body: { text: '$text', voice: '$voice', speed: '$speed', format: 'pcm_24k_16bit' }
        },
        custom: { path: '', list: '', voice: 'default', body: { text: '$text', voice: '$voice' } }
    };

    function check(ok, message) {
        if (!ok) throw new Error(message);
    }

    function endpoint(raw) {
        let url;
        try { url = new URL(raw); } catch { throw new Error('Enter a complete speech URL.'); }
        const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
        check(url.protocol === 'https:' || (local && url.protocol === 'http:'),
            'Use HTTPS or local HTTP on localhost or 127.0.0.1.');
        check(!url.username && !url.password && !/[?#*\\]/.test(raw) && !url.hostname.includes('*'),
            'Remove credentials, wildcards, query strings and fragments from the URL.');
        return url.href;
    }

    function permission(raw) {
        const url = new URL(endpoint(raw));
        // Match patterns have no port. Fetch is still bound to the exact saved URL.
        return { origins: [url.protocol + '//' + url.hostname + '/*'] };
    }

    function body(template, { text, model, voice, speed }) {
        check(typeof text === 'string' && text.trim(), 'Enter text to speak.');
        check(typeof template === 'string' && template.length <= 8192, 'Use a JSON body under 8 KB.');
        let usedText = false;
        let data;
        try {
            data = JSON.parse(template, (key, value) => {
                if (value === '$text') { usedText = true; return text; }
                if (value === '$voice') return voice;
                if (value === '$model') return model;
                if (value === '$speed') return speed;
                if (value === '$lengthScale') return 1 / speed;
                return value;
            });
        } catch { throw new Error('Check the JSON body, including double quotes.'); }
        check(data && typeof data === 'object' && !Array.isArray(data) && usedText,
            'Use a JSON object with "$text" as a value.');
        return data;
    }

    function voices(payload) {
        let rows = payload?.voices ?? payload?.data ?? payload;
        if (!Array.isArray(rows)) {
            if (!rows || typeof rows !== 'object') return [];
            rows = Object.keys(rows).filter(key => rows[key] && typeof rows[key] === 'object' && !Array.isArray(rows[key]));
        }
        const ids = rows.map(row => typeof row === 'string' ? row : row?.id ?? row?.voice_id ?? row?.name);
        return [...new Set(ids.filter(id => typeof id === 'string').map(id => id.trim())
            .filter(id => id && id.length <= 256 && !/[\r\n\0]/.test(id)))].slice(0, 1000);
    }

    function validate(record, discovery = false) {
        const url = new URL(endpoint(record.url));
        check(Object.hasOwn(presets, record.preset), 'Choose a preset.');
        if (record.preset === 'reverb') {
            check(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname) && record.auth === 'none' && !record.key,
                'Reverb requires local HTTP without credentials.');
        }
        if (record.list) {
            check(record.list.startsWith('/') && new URL(endpoint(url.origin + record.list)).origin === url.origin,
                'Enter a voice path starting with / on the same server.');
        }
        check(['none', 'bearer', 'x-api-key', 'xi-api-key', 'api-key'].includes(record.auth), 'Choose authentication.');
        if (record.auth !== 'none') check(typeof record.key === 'string' && /^[\x21-\x7e]+$/.test(record.key),
            'Enter the API key for this endpoint.');
        if (discovery) {
            check(record.list, 'Enter a voice path or type voice IDs manually.');
            return;
        }
        check(record.name, 'Name this server.');
        check(record.voices.length, 'Load voices or enter at least one voice ID.');
        if (url.pathname.split('/').includes('$voice')) record.voices.forEach(checkPathVoice);
        check(!record.template.includes('"$model"') || record.model, 'Enter a model ID.');
        check(['audio', 'pcm', 'json'].includes(record.format), 'Choose the returned audio format.');
        if (record.format === 'pcm') check(Number.isInteger(record.rate) && record.rate >= 8000 && record.rate <= 96000,
            'PCM sample rate must be 8000 to 96000 Hz.');
        const sample = body(record.template, { text: 'Test', voice: record.voices[0], model: record.model, speed: 1 });
        if (record.preset === 'reverb') check(sample.speed === 1 && !record.template.includes('"$speed"') && sample.response_format === 'wav' && record.format === 'audio',
            'Reverb requires speed 1 and WAV audio.');
    }

    // One transaction per operation. Replacing a server rotates its id, invalidating stale voice handles.
    async function records(replace, next) {
        const db = await new Promise((resolve, reject) => {
            const open = indexedDB.open('tts-servers', 1);
            open.onupgradeneeded = () => open.result.createObjectStore('servers', {keyPath:'id'});
            open.onerror = () => reject(new Error('Could not open local server settings.'));
            open.onsuccess = () => resolve(open.result);
        });
        try {
            return await new Promise((resolve, reject) => {
                const tx = db.transaction('servers', replace || next ? 'readwrite' : 'readonly');
                const store = tx.objectStore('servers');
                const read = store.getAll();
                read.onsuccess = () => {
                    if (replace) {
                        if (!read.result.some(row => row.id === replace)) return tx.abort();
                        store.delete(replace);
                    }
                    if (next) store.add(next);
                };
                tx.oncomplete = () => resolve(read.result);
                tx.onabort = () => reject(new Error('Server update failed. Reload Options and try again.'));
            });
        } finally { db.close(); }
    }

    async function catalog() {
        return (await records()).flatMap(server => server.voices.map((voice, index) => {
            const id = prefix + server.id + '/' + index;
            return { id, voiceURI: 'server:' + id, name: server.name + ' · ' + voice,
                lang: '', source: 'server', configured: true, default: false,
                ...(server.preset === 'reverb' ? {reverb:true} : {}) };
        }));
    }

    async function resolve(id) {
        const [, key, index] = id.split('/');
        const record = (await records()).find(row => row.id === key);
        check(record && /^\d+$/.test(index) && record.voices[index] && id === prefix + key + '/' + index,
            'Server changed or was removed. Select a voice again in Options.');
        return { record, voice: record.voices[index] };
    }

    function checkPathVoice(voice) {
        check(voice && !/^(\.|\.\.)$|[\\/]/.test(voice), 'Use a voice ID that fits one path segment.');
    }

    function speechTarget(raw, voice) {
        const url = new URL(endpoint(raw));
        if (url.pathname.split('/').includes('$voice')) {
            checkPathVoice(voice);
            url.pathname = url.pathname.split('/').map(part => part === '$voice' ? encodeURIComponent(voice) : part).join('/');
        }
        return url.href;
    }

    async function request(record, signal, data, voice) {
        validate(record, !data);
        check(await chrome.permissions.contains(permission(record.url)), 'Allow access in Options and try again.');
        check(!signal.aborted, 'Request cancelled.');
        const url = new URL(endpoint(record.url));
        const headers = {};
        if (record.auth === 'bearer') headers.Authorization = 'Bearer ' + record.key;
        else if (record.auth !== 'none') headers[record.auth] = record.key;
        if (data) headers['Content-Type'] = 'application/json';
        const response = await fetch(data ? speechTarget(url.href, voice) : url.origin + record.list, {
            method: data ? 'POST' : 'GET', headers, signal, credentials: 'omit', redirect: 'error',
            cache: 'no-store', referrerPolicy: 'no-referrer', body: data ? JSON.stringify(data) : undefined
        }).catch(() => { throw new Error('Cannot reach server. Check the URL, permission and timeout.'); });
        check(response.ok, 'Server returned HTTP ' + response.status + '. Check the endpoint, key and request.');
        const limit = data ? 12 * 1024 * 1024 : 2 * 1024 * 1024;
        const reader = response.body?.getReader();
        check(reader, 'Server response is empty.');
        const chunks = [];
        let length = 0;
        while (true) {
            const {done, value} = await reader.read();
            if (done) break;
            length += value.length;
            if (length > limit) {
                await reader.cancel();
                throw new Error('Response too large. Use a shorter sentence or smaller audio format.');
            }
            chunks.push(value);
        }
        check(length && !signal.aborted, 'Empty or cancelled response.');
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        if (!data) {
            let payload;
            try { payload = JSON.parse(new TextDecoder().decode(bytes)); }
            catch { throw new Error('Expected a JSON voice list. Enter voice IDs manually.'); }
            const found = voices(payload);
            check(found.length, 'No voice IDs found. Enter them manually.');
            return found;
        }
        if (record.format === 'json') {
            try {
                const payload = JSON.parse(new TextDecoder().decode(bytes));
                const content = payload.audioContent ?? payload.audio;
                if (typeof content === 'string' && content.length) {
                    const decoded = Uint8Array.from(atob(content), c => c.charCodeAt(0));
                    if (decoded.length) return {bytes:decoded, encoded:true, sampleRate:null};
                }
            } catch { /* Never display the response or a parser error containing its data. */ }
            throw new Error('Expected base64 audioContent or audio in a JSON response.');
        }
        const type = response.headers.get('Content-Type') || '';
        check(!/json|text\/|html|xml/i.test(type), 'Expected audio from the server.');
        const pcm = record.format === 'pcm';
        const sampleRate = pcm ? Number(response.headers.get('X-Audio-Sample-Rate') || record.rate) : null;
        if (pcm) {
            const declared = response.headers.get('X-Audio-Length');
            const header = String.fromCharCode(...bytes.subarray(0,12));
            check(length % 2 === 0 && (!declared || Number(declared) === length) &&
                Number.isInteger(sampleRate) && sampleRate >= 8000 && sampleRate <= 96000 &&
                !/audio\/(x-)?(wav|mpeg|mp3|ogg|flac|mp4)/i.test(type) && !/^(RIFF....WAVE|OggS|fLaC|ID3)/s.test(header),
                'Invalid PCM response. Check the response audio setting and sample rate.');
        }
        return { bytes, sampleRate, encoded: !pcm };
    }

    function speak(record, voice, text, speed, signal) {
        const data = body(record.template, {text, model:record.model, voice, speed});
        return request(record, signal, data, voice);
    }

    globalThis.TTSServers = Object.freeze({ prefix, presets, endpoint, permission, body, voices,
        validate, records, catalog, resolve, request, speak });
})();
