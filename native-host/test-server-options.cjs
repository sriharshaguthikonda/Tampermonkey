// Run with PLAYWRIGHT_PATH pointing to Playwright. No installed profiles or native host required.
// READER_TEST_PIPER optionally adds a live, ephemeral loopback Piper server to the same checks.
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const {once} = require('node:events');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const requests = [];
const server = http.createServer(async (req, res) => {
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

async function check(context, url) {
    const isWorker = w => w.url().endsWith('/background.js');
    const worker = context.serviceWorkers().find(isWorker) ||
        await context.waitForEvent('serviceworker', {predicate:isWorker});
    const ui = await context.newPage();
    const errors = [];
    ui.on('pageerror', error => errors.push(error.message));
    await ui.goto(new URL('options.html', worker.url()).href);
    await ui.evaluate(() => chrome.storage.local.set({independentSpeech:true}));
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
        await check(context, 'http://127.0.0.1:'+server.address().port);
    } finally {
        await context?.close();
        server.closeAllConnections();
        server.close();
    }
})().catch(error => { console.error(error); process.exitCode=1; });
