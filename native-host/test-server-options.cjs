// Run with PLAYWRIGHT_PATH pointing to Playwright. No installed profiles or native host required.
// READER_TEST_PIPER optionally adds a live, ephemeral loopback Piper server to the same checks.
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const {once} = require('node:events');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const requests = [];
const trialSentences = [
    'The quiet library has a small window overlooking the trees.',
    'A silver bicycle waited beside the garden gate.',
    'Tomorrow the visitors will return to the seaside museum.'
];
const server = http.createServer(async (req, res) => {
    if (req.url === '/reverb-reader') {
        res.setHeader('Content-Type', 'text/html');
        return res.end('<main>' + trialSentences.map(s => '<p>' + s + '</p>').join('') + '</main>');
    }
    if (req.url === '/reader') {
        res.setHeader('Content-Type', 'text/html');
        return res.end('<main><p>The quiet library has a small window overlooking the trees.</p></main>');
    }
    if (req.url === '/favicon.ico') return res.end();
    let body = '';
    for await (const part of req) body += part;
    requests.push({path:req.url, auth:req.headers.authorization, body:body && JSON.parse(body)});
    if (req.url === '/v1/audio/voices') return res.end(JSON.stringify({voices:['ava', 'echo']}));
    if (req.url === '/redirect') return res.writeHead(307, {Location:'/leak'}).end();
    if (req.url === '/invalid') return res.writeHead(200, {'Content-Type':'application/json'}).end('{}');
    if (req.url === '/slow') {
        res.once('close', () => { server.aborted = true; });
        return;
    }
    if (req.url === '/pcm') return res.end(Buffer.alloc(4800));
    // 100 ms mono WAV. The browser must decode the container, not treat the header as PCM.
    const wav = Buffer.alloc(4844);
    wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(24000,24); wav.writeUInt32LE(48000,28); wav.writeUInt16LE(2,32);
    wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(4800,40);
    res.writeHead(200, {'Content-Type':'audio/wav'}).end(wav);
});

async function checkReverb(context, url, endpoint, restart, speedResults) {
    const worker = context.serviceWorkers().find(w => w.url().endsWith('/background.js')) ||
        await context.waitForEvent('serviceworker', {predicate:w => w.url().endsWith('/background.js')});
    assert.ok(worker, 'Edge extension worker required');
    const ui = await context.newPage();
    await ui.goto(new URL('options.html', worker.url()).href);
    const result = async (button, expected) => {
        await ui.click('#tts' + button);
        await ui.waitForFunction(() => document.querySelector('#ttsResult').textContent !== 'Working…');
        assert.match(await ui.innerText('#ttsResult'), expected);
    };
    const select = async label => {
        await ui.waitForFunction(name => [...document.querySelector('#voiceUri').options]
            .some(o => o.textContent.includes(name)), label);
        const value = await ui.locator('#voiceUri option').filter({hasText:label}).first().getAttribute('value');
        await ui.selectOption('#voiceUri', value);
        await ui.waitForFunction(async v =>
            (await chrome.storage.sync.get('settingsByProfile')).settingsByProfile?.local?.voiceUri === v, value);
        return value;
    };
    if (!restart) {
        // The coordinator caches this setting at worker startup. Use the real
        // panel control so the current worker and the next start agree.
        await ui.getByLabel('Independent mode for this profile').evaluate(el => {
            if (!el.checked) el.click();
        });
        await ui.waitForFunction(async () => (await chrome.storage.local.get('independentSpeech')).independentSpeech);
        await ui.selectOption('#settingsProfile', 'local');
        await ui.waitForFunction(() => !document.querySelector('#ttsSave').closest('.field').inert);
        await ui.fill('#ttsName', 'Reverb trial');
        // Exercise replacing a previous cloud URL when the Reverb preset is available.
        await ui.fill('#ttsUrl', 'https://api.openai.com/v1/audio/speech');
        await ui.selectOption('#ttsPreset', 'reverb');
        assert.equal(await ui.inputValue('#ttsUrl'), 'http://127.0.0.1:17864/v1/audio/speech');
        if (new URL(endpoint).port === '17864') {
            await ui.click('#ttsReverbCheck');
            await ui.waitForFunction(() => /^Model (loaded|idle)/.test(document.querySelector('#ttsReverbStatus').textContent));
        }
        await ui.fill('#ttsUrl', endpoint);
        await ui.selectOption('#ttsAuth', 'none');
        assert.equal(await ui.inputValue('#ttsModel'), 'reverb');
        assert.deepEqual((await ui.inputValue('#ttsVoices')).split(/\r?\n/),
            ['en_female_narrator','en_male_narrator_1']);
        await ui.selectOption('#ttsFormat', 'audio');
        await result('Test', /Playing en_female_narrator/);
        // The fixture returns HTTP 200 JSON and must never be accepted as audio.
        await ui.fill('#ttsUrl', url + '/invalid');
        await result('Test', /Expected audio/);
        await ui.fill('#ttsUrl', endpoint);
        await result('Save', /Server saved/);
    } else {
        await ui.selectOption('#settingsProfile', 'local');
    }
    const page = await context.newPage();
    await page.goto(url + '/reverb-reader');
    await page.bringToFront();
    await page.locator('#tts-overlay-controls').waitFor({state:'attached'});
    const inPage = async (op, value = null) => worker.evaluate(async ({url,op,value}) => {
        const tab = (await chrome.tabs.query({url:'http://127.0.0.1/*'})).find(t => t.url === url + '/reverb-reader');
        const [reply] = await chrome.scripting.executeScript({target:{tabId:tab.id},args:[op,value],func:async (op,value) => {
          try {
            const r = window.__TTSNS.TTSReader;
            if (op === 'setup') {
                const events = window.__reverbTrialEvents = [];
                const highlights = window.__reverbTrialHighlights = [];
                // Observe only the reader's generated WAVs, never system or tab audio.
                const signals = new Map();
                const create = URL.createObjectURL.bind(URL);
                URL.createObjectURL = blob => {
                    const id = create(blob);
                    if (blob.type === 'audio/wav') {
                        signals.set(id, blob.arrayBuffer().then(buffer => {
                            const bytes = new Uint8Array(buffer);
                            return String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
                                new Int16Array(buffer, 44, Math.max(0, Math.floor((bytes.length - 44) / 2)))
                                    .some(sample => Math.abs(sample) > 10);
                        }));
                    }
                    return id;
                };
                const play = HTMLMediaElement.prototype.play;
                HTMLMediaElement.prototype.play = function(...args) {
                    const index = r.serverPlaybackState?.paragraphIndex;
                    const signal = signals.get(this.src);
                    signals.delete(this.src);
                    let started;
                    this.addEventListener('playing', () => {
                        started = performance.now();
                        const event = {type:'start', audible:false, index, at:started, rate:this.playbackRate,
                            duration:this.duration / this.playbackRate};
                        events.push(event);
                        signal?.then(ok => { event.audible = ok; });
                    }, {once:true});
                    this.addEventListener('ended', () => events.push({type:'end', at:performance.now(),
                        elapsed:started ? (performance.now()-started)/1000 : 0}), {once:true});
                    this.addEventListener('pause', () => {
                        if (started && !this.ended) events.push({type:'stopped'});
                    }, {once:true});
                    return play.apply(this, args);
                };
                setInterval(() => {
                    if (window.__reverbTrialSoak) return;
                    const range = r.currentWordRange;
                    const span = r.currentWordSpan;
                    const node = range?.startContainer || span;
                    const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
                    const paragraph = element?.closest('p');
                    if (!paragraph || (!span && !CSS.highlights?.has('tts-current-word'))) return;
                    const rects = range ? [...range.getClientRects()] : [span.getBoundingClientRect()];
                    if (!rects.some(rect => rect.width > 0 && rect.height > 0 && rect.bottom > 0 &&
                        rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth)) return;
                    const style = getComputedStyle(element, range ? '::highlight(tts-current-word)' : null);
                    if (!style.backgroundColor || style.backgroundColor === 'transparent' ||
                        style.backgroundColor === 'rgba(0, 0, 0, 0)') return;
                    const prefix = document.createRange();
                    prefix.selectNodeContents(paragraph);
                    if (range) prefix.setEnd(range.startContainer, range.startOffset);
                    else prefix.setEndBefore(span);
                    const item = {paragraph:[...document.querySelectorAll('main p')].indexOf(paragraph),
                        offset:prefix.toString().length};
                    if (JSON.stringify(highlights.at(-1)) !== JSON.stringify(item)) highlights.push(item);
                }, 30);
                return true;
            }
            if (op === 'events') return window.__reverbTrialEvents;
            if (op === 'highlights') return window.__reverbTrialHighlights;
            if (op === 'soak-prepare') {
                const main = document.querySelector('main');
                main.replaceChildren(...value.map(text => {
                    const p = document.createElement('p');
                    p.textContent = text;
                    return p;
                }));
                window.__reverbTrialSoak = true;
                return true;
            }
            if (op === 'stop') { r.stopTTS(false); return true; }
            if (op === 'status') return {active:r.continuousReadingActive, tts:r.ttsActive,
                paragraph:r.currentParagraphIndex, count:r.paragraphsList.length, failures:r.serverFailures,
                coordinated:r.coordinated?.(), lock:r.playbackLockOwned, channelAllowed:r.channel?.allowed?.(),
                voiceMatches:r.CONFIG.VOICE_URI === value};
            const {voice, rate} = value;
            for (let i=0;i<120 && r.CONFIG.VOICE_URI !== voice;i++) await new Promise(resolve => setTimeout(resolve,25));
            if (r.CONFIG.VOICE_URI !== voice) throw new Error('Voice did not propagate');
            r.CONFIG.LOOP_ON_END = false;
            r.CONFIG.CLICK_START_SKIP_WORDS = 0;
            if (window.__reverbTrialSoak) r.CONFIG.SERVER_PRECACHE_MODE = true;
            r.setSpeechRate(rate, true);
            window.__reverbTrialEvents.length = 0;
            window.__reverbTrialHighlights.length = 0;
            for (let i=0;i<120 && r.coordinated?.();i++) await new Promise(resolve => setTimeout(resolve,25));
            if (r.coordinated?.()) throw new Error('Reader is still coordinated');
            r.refreshParagraphsIfNeeded(true);
            r.continuousReadingActive = true;
            r.readFromParagraph(0);
            return true;
          } catch (error) {
            return {trialError:String(error?.stack || error)};
          }
        }});
        if (reply.error) throw new Error(reply.error.message);
        if (reply.result?.trialError) throw new Error(reply.result.trialError);
        return reply.result;
    }, {url,op,value});
    await inPage('setup');
    if (restart) {
        await ui.bringToFront();
        await ui.waitForFunction(() => document.querySelector('#voiceUri').selectedOptions[0]?.textContent
            .includes('Reverb trial · en_male_narrator_1'), null, {polling:100});
    }
    const play = async (value, rate) => {
        await page.bringToFront();
        await page.keyboard.press('a'); // User activation without hitting the reader overlay.
        assert.equal(await inPage('read', {voice:value, rate}), true, 'Reader did not start');
        let events = [];
        const deadline = Date.now() + 60000;
        while (Date.now() < deadline) {
            events = await inPage('events');
            if (!events.length && Date.now() > deadline - 45000) {
                throw new Error('No reader audio started: ' + JSON.stringify(await inPage('status', value)));
            }
            if (events.filter(e => e.type === 'end').length >= trialSentences.length) break;
            await page.waitForTimeout(100);
        }
        assert.equal(events.filter(e => e.type === 'start' && e.audible).length, trialSentences.length, JSON.stringify(events));
        assert.equal(events.filter(e => e.type === 'end').length, trialSentences.length, JSON.stringify(events));
        assert.equal(events.filter(e => e.type === 'stopped').length, 0, JSON.stringify(events));
        assert.deepEqual(events.filter(e => e.type === 'start').map(e => e.index), [0,1,2]);
        assert.ok(events.filter(e => e.type === 'start').every(e => e.rate === Math.min(2.25,rate)));
        const highlights = await inPage('highlights');
        for (let paragraph=0; paragraph<trialSentences.length; paragraph++) {
            const offsets = highlights.filter(h => h.paragraph === paragraph).map(h => h.offset);
            assert.ok(offsets.some((offset, index) => index > 0 && offset > offsets[index-1]),
                'No visible word progression in paragraph ' + paragraph + ': ' + JSON.stringify(highlights));
        }
        return {duration:events.filter(e => e.type === 'start').map(e => e.duration),
            elapsed:events.filter(e => e.type === 'end').map(e => e.elapsed)};
    };
    for (const voice of ['en_female_narrator','en_male_narrator_1']) {
        const value = await select('Reverb trial · ' + voice);
        const normal = await play(value, 1);
        if (process.env.READER_TEST_REVERB_NORMAL_ONLY) {
            console.log('PASS Reverb normal playback and visible word progression', voice, restart ? 'after restart' : 'before restart');
            continue;
        }
        const double = await play(value, 2);
        const faster = await play(value, 2.5);
        const total = values => values.reduce((sum, duration) => sum + duration, 0);
        const speed = total(normal.elapsed) / total(faster.elapsed);
        const aboveDouble = total(double.elapsed) / total(faster.elapsed);
        speedResults.push({voice,restart,normal,double,faster,speed,aboveDouble});
        console.log('PASS Reverb site playback and visible word progression', voice, restart ? 'after restart' : 'before restart',
            {normal,double,faster,speed,aboveDouble});
    }
    if (process.env.READER_TEST_REVERB_SOAK && !restart) {
        // Fresh, numbered neutral paragraphs make repetition and reordering observable.
        const paragraphs = Array.from({length:500}, (_, i) =>
            'At stop ' + (i+1) + ', the guide described the garden, the library, and the paths leading to the museum.');
        assert.equal(await inPage('soak-prepare', paragraphs), true);
        const value = await select('Reverb trial · en_female_narrator');
        await page.bringToFront();
        await page.keyboard.press('a');
        assert.equal(await inPage('read', {voice:value, rate:2.5}), true);
        const deadline = Date.now() + 660000;
        let events = [];
        while (Date.now() < deadline) {
            events = await inPage('events');
            const starts = events.filter(e => e.type === 'start');
            if (starts.length && starts.at(-1).at - starts[0].at >= 600000) break;
            if (events.some(e => e.type === 'stopped')) break;
            await page.waitForTimeout(1000);
        }
        await inPage('stop');
        await select('Reverb trial · en_male_narrator_1');
        const starts = events.filter(e => e.type === 'start');
        const ends = events.filter(e => e.type === 'end');
        assert.ok(starts.length > 1 && starts.at(-1).at - starts[0].at >= 600000, 'Soak did not reach ten minutes');
        assert.ok(starts.every((e, i) => e.audible && e.index === i), 'Soak repeated, skipped or reordered paragraphs');
        assert.equal(events.filter(e => e.type === 'stopped').length, 0, 'Soak stopped early');
        assert.ok(ends.length >= starts.length - 1, 'Soak has incomplete playback');
        const gaps = starts.slice(1).map((e, i) => Math.max(0, e.at - ends[i].at));
        const elapsedSeconds = (starts.at(-1).at-starts[0].at)/1000;
        const sourceSeconds = starts.slice(0,-1).reduce((sum, e) => sum + e.duration * e.rate, 0);
        console.log('PASS ten-minute Reverb soak', {paragraphs:starts.length, elapsedSeconds,
            maxGapMs:Math.max(...gaps), meanGapMs:gaps.reduce((a,b)=>a+b,0)/gaps.length,
            includingGaps:sourceSeconds / elapsedSeconds});
    }
    await page.close();
    await ui.close();
}

async function check(context, url) {
    const isWorker = w => w.url().endsWith('/background.js');
    const worker = context.serviceWorkers().find(isWorker) ||
        await context.waitForEvent('serviceworker', {predicate:isWorker});
    const ui = await context.newPage();
    const errors = [];
    ui.on('pageerror', error => errors.push(error.message));
    await worker.evaluate(() => { chrome.runtime.connectNative = () => { throw new Error('Isolated test'); }; });
    await ui.goto(new URL('options.html', worker.url()).href);
    await ui.getByLabel('Independent mode for this profile').evaluate(el => { if (!el.checked) el.click(); });
    await ui.waitForFunction(async () => (await chrome.storage.local.get('independentSpeech')).independentSpeech);
    await ui.selectOption('#settingsProfile', 'local');
    await ui.waitForFunction(() => !document.querySelector('#ttsSave').closest('.field').inert);
    const result = async (button, expected) => {
        await ui.click('#tts' + button);
        await ui.waitForFunction(() => document.querySelector('#ttsResult').textContent !== 'Working…');
        assert.match(await ui.innerText('#ttsResult'), expected);
    };
    const currentVoice = () => ui.inputValue('#voiceUri');
    async function select(label) {
        await ui.waitForFunction(name => [...document.querySelector('#voiceUri').options]
            .some(o => o.textContent.includes(name)), label);
        const handle = await ui.locator('#voiceUri option').filter({hasText:label}).first().getAttribute('value');
        await ui.selectOption('#voiceUri', handle);
        for (let attempt = 0; attempt < 60; attempt++) {
            const stored = await worker.evaluate(async () =>
                (await chrome.storage.sync.get('settingsByProfile')).settingsByProfile?.local?.voiceUri);
            if (stored === handle) return handle;
            await ui.waitForTimeout(50);
        }
        assert.fail('Selected voice was not saved for localhost');
    }
    assert.equal(await ui.isVisible('#ttsTemplate'),true);
    await ui.fill('#settingsSearch','JSON request body');
    for (const id of ['#ttsTemplate','#ttsUrl','#ttsSave']) assert(await ui.isVisible(id));
    await ui.click('#clearSearch');
    assert.ok(await ui.isHidden('#ttsReverbSettings'));
    await ui.selectOption('#ttsPreset','reverb');
    assert.ok(await ui.isVisible('#ttsReverbSettings'));
    assert.match(await ui.inputValue('#ttsReverbCommand'), /-IdleMinutes 10 -Threads 16$/);
    await ui.selectOption('#ttsReverbIdle','0');
    await ui.selectOption('#ttsReverbThreads','8');
    await ui.check('#ttsReverbOrigins');
    assert.match(await ui.inputValue('#ttsReverbCommand'), /-IdleMinutes 0 -Threads 8 -ChatGPTOrigins$/);
    await ui.waitForFunction(async () => (await chrome.storage.local.get('ttsReverbLaunch')).ttsReverbLaunch?.origins);
    await ui.reload();
    await ui.selectOption('#settingsProfile','local');
    await ui.waitForFunction(() => !document.querySelector('#ttsSave').closest('.field').inert);
    await ui.selectOption('#ttsPreset','reverb');
    await ui.waitForFunction(() => document.querySelector('#ttsReverbThreads').value === '8');
    assert.match(await ui.inputValue('#ttsReverbCommand'), /-IdleMinutes 0 -Threads 8 -ChatGPTOrigins$/);
    await ui.selectOption('#ttsPreset','openai');
    assert.ok(await ui.isHidden('#ttsReverbSettings'));
    await ui.fill('#ttsName','Studio');
    await ui.fill('#ttsUrl',url);
    await ui.selectOption('#ttsAuth','bearer');
    await ui.fill('#ttsKey','fixture-credential');
    await result('Discover', /Loaded 2/);
    assert.equal(await ui.inputValue('#ttsVoices'), 'ava\necho');
    await result('Test', /Playing ava · 0.10/);
    assert.equal(requests.at(-1).body.input, 'The quick brown fox jumps over the lazy dog.');
    assert.equal(requests.at(-1).auth, 'Bearer fixture-credential');
    await result('Save', /Server saved/);
    assert.equal(await currentVoice(), '');
    await ui.reload();
    await ui.waitForFunction(() => document.getElementById('ttsConnection').options.length === 2);
    await ui.selectOption('#settingsProfile','local');
    await ui.selectOption('#ttsConnection',{label:'Studio'});
    assert.equal(await ui.inputValue('#ttsKey'),'');
    await ui.fill('#ttsUrl',url+'/leak');
    await result('Test',/Enter the API key/);
    assert.ok(!requests.some(r => r.path === '/leak'));
    for (const [route, msg] of [['redirect',/Cannot reach/],['invalid',/Expected audio/]]) {
        await ui.fill('#ttsUrl',url+'/'+route);
        await ui.fill('#ttsKey','fixture-credential');
        await result('Test',msg);
    }
    assert.ok(!requests.some(r => r.path === '/leak'));
    await ui.selectOption('#ttsConnection','');
    await ui.selectOption('#ttsPreset','custom');
    await ui.fill('#ttsName','Second');
    await ui.fill('#ttsUrl',url+'/pcm');
    await ui.fill('#ttsVoices','ava');
    await ui.selectOption('#ttsFormat','pcm');
    await ui.fill('#ttsTemplate','{"message":"$text","speaker":"$voice"}');
    await result('Save',/Server saved/);

    const page = await context.newPage();
    await page.goto(url+'/reader');
    await page.locator('#tts-overlay-controls').waitFor({state:'attached'});
    await page.locator('p').first().click();
    const run = (op, value = null) => worker.evaluate(async ({op,value,url}) => {
        const tab = (await chrome.tabs.query({url:'http://127.0.0.1/*'})).find(t => t.url === url+'/reader');
        const [reply] = await chrome.scripting.executeScript({target:{tabId:tab.id},args:[op,value],func:async (op,value) => {
            const r = window.__TTSNS.TTSReader;
            if (op === 'auto') {
                await r.fetchServerVoices(true);
                return r.findAutoPreferredServerVoice()?.configured === true;
            }
            if (op === 'reject') {
                const stored = (await chrome.storage.sync.get('settingsByProfile')).settingsByProfile.local.voiceUri;
                const result = await chrome.runtime.sendMessage({action:'synthesizeServerTts',
                    voiceId:value.slice(7), text:'Wrong destination.', requestId:'unselected'});
                return {ok:result.ok,stored,requested:value};
            }
            if (op === 'stop') { r.stopTTS(); return true; }
            for (let i=0;i<80 && r.CONFIG.VOICE_URI !== value;++i) await new Promise(resolve => setTimeout(resolve,25));
            if (r.CONFIG.VOICE_URI !== value) return 'voice did not propagate';
            if (op === 'play') {
                await r.playServerSingleUtterance('Another complete sentence for the speech test.');
                for (let i = 0; i < 80 && !r.isServerAudioPlaying(); i++) {
                    await new Promise(resolve => setTimeout(resolve, 20));
                }
                const started = r.isServerAudioPlaying();
                r.stopTTS(false);
                return started && !r.isServerAudioPlaying();
            }
            const state = {playbackSessionId:r.playbackSessionId, paragraphIndex:0,
                sentences:[{text:'Read this sentence.',startOffset:0}]};
            try {
                const audio = await r.getOrFetchServerSentenceAudio(state,0);
                return [audio.audioBuffer.duration, audio.safeSpeed];
            } catch (error) { return error.message; }
        }});
        return reply.result;
    }, {op,value,url});
    assert.equal(await run('auto'),false);
    const first = await select('Studio · ava');
    const initial = await run('read',first);
    assert.ok(Math.abs(initial[0]-.1)<.001, JSON.stringify(initial));
    assert.equal(requests.at(-1).path,'/v1/audio/speech');
    assert.equal(requests.at(-1).body.voice,'ava');
    assert.equal(requests.at(-1).body.input,'Read this sentence.');
    assert.equal(requests.at(-1).body.response_format,'wav');
    assert.equal(requests.at(-1).auth,'Bearer fixture-credential');
    const second = await select('Second · ava');
    assert.notEqual(first,second);
    const before = requests.length;
    assert.deepEqual(await run('reject',first),{ok:false,stored:second,requested:first});
    assert.equal(requests.length,before);
    const next = await run('read',second);
    assert.ok(Math.abs(next[0]-.1)<.001, JSON.stringify(next));
    assert.equal(next[1],null);
    assert.equal(requests.at(-1).auth,undefined);
    assert.deepEqual(requests.at(-1).body,{message:'Read this sentence.',speaker:'ava'});
    const storage = await ui.evaluate(async () => JSON.stringify(await Promise.all([
        chrome.storage.sync.get(null),chrome.storage.local.get(null),chrome.storage.session.get(null),
        chrome.runtime.sendMessage({action:'getServerVoices'})
    ])));
    assert.doesNotMatch(storage,/fixture-credential|\/pcm|audio\/speech/);
    await ui.fill('#ttsUrl',url+'/slow');
    await result('Save',/Server saved/);
    await ui.waitForFunction(() => document.querySelector('#voiceUri').selectedOptions[0].text.includes('Unavailable'));
    assert.equal(await currentVoice(),second);
    const slow = await select('Second · ava');
    assert.notEqual(slow,second);
    const pending = run('read',slow);
    for (let n=0; n<100 && requests.at(-1).path !== '/slow'; n++) await ui.waitForTimeout(30);
    assert.equal(requests.at(-1).path,'/slow');
    await run('stop');
    assert.match(await pending,/stale|cancel|abort|cannot reach/i);
    for (let n=0; n<50 && !server.aborted; n++) await ui.waitForTimeout(30);
    assert.ok(server.aborted,'stop must abort the pending network request');
    ui.once('dialog', d => d.accept());
    await result('Delete',/deleted/);
    assert.equal(await ui.locator('#ttsConnection option').count(),2);
    console.log('PASS Edge server editor, auth, discovery, redirect refusal, reload, explicit selection, WAV, PCM, cache isolation, stale handles, cancellation and delete');
    if (process.env.READER_TEST_PIPER) {
        const origin = new URL(process.env.READER_TEST_PIPER);
        assert.equal(origin.hostname,'127.0.0.1');
        await ui.selectOption('#ttsPreset','piper');
        await ui.fill('#ttsName','Piper local');
        await ui.fill('#ttsUrl',origin.href);
        await result('Discover',/Loaded/);
        await result('Test',/Playing/);
        await result('Save',/Server saved/);
        const voice = await select('Piper local ·');
        const sample = await run('read',voice);
        assert.ok(Array.isArray(sample) && sample[0] > .25, JSON.stringify(sample));
        assert.equal(await run('play',voice),true);
        console.log('PASS live Piper voice discovery, test, selected voice, sentence decode, source start and stop', sample);
    }
    assert.deepEqual(errors,[]);
}

(async () => {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    let context;
    try {
        const dir = path.resolve(__dirname,'../edge-extension');
        context = await chromium.launchPersistentContext('',{channel:'msedge', headless:true,
            args:['--disable-extensions-except='+dir,'--load-extension='+dir,'--disable-background-networking','--mute-audio']});
        context.setDefaultTimeout(12000);
        const url = 'http://127.0.0.1:'+server.address().port;
        await check(context, url);
        if (process.env.READER_TEST_REVERB) {
            const endpoint = new URL(process.env.READER_TEST_REVERB);
            assert.equal(endpoint.protocol, 'http:');
            assert.equal(endpoint.hostname, '127.0.0.1');
            assert.equal(endpoint.pathname, '/v1/audio/speech');
            assert.ok(!endpoint.username && !endpoint.password && !endpoint.search && !endpoint.hash);
            await context.close();
            context = null;
            const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'reader-reverb-'));
            const speedResults = [];
            try {
                for (const restart of [false, true]) {
                    context = await chromium.launchPersistentContext(profile, {channel:'msedge', headless:true,
                        args:['--disable-extensions-except='+dir,'--load-extension='+dir,'--disable-background-networking','--mute-audio']});
                    context.setDefaultTimeout(12000);
                    // Set independent mode in the fresh profile before opening any
                    // reader page. Avoid contacting a registered desktop helper.
                    if (!restart) {
                        const w = context.serviceWorkers().find(w => w.url().endsWith('/background.js')) ||
                            await context.waitForEvent('serviceworker', {predicate:w => w.url().endsWith('/background.js')});
                        await w.evaluate(() => { chrome.runtime.connectNative = () => { throw new Error('Isolated test'); }; });
                    }
                    await checkReverb(context, url, endpoint.href, restart, speedResults);
                    await context.close();
                    context = null;
                }
            } finally {
                await context?.close();
                context = null;
                await fs.rm(profile, {recursive:true, force:true});
            }
            if (!process.env.READER_TEST_REVERB_NORMAL_ONLY) {
                assert.ok(speedResults.length === 4 && speedResults.every(r => r.speed > 2.05 && r.aboveDouble > 1.03),
                    'Delivered speed must exceed 2x: ' + JSON.stringify(speedResults));
            }
        }
    } finally {
        await context?.close();
        server.closeAllConnections();
        server.close();
    }
})().catch(error => { console.error(error); process.exitCode=1; });
