// Opt-in smoke test for the userscript Reverb path. Run with PLAYWRIGHT_PATH and
// READER_TEST_REVERB=http://127.0.0.1:17864/v1/audio/speech.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');

(async () => {
    if (!process.env.READER_TEST_REVERB) return console.log('SKIP userscript Reverb (set READER_TEST_REVERB)');
    const endpoint = new URL(process.env.READER_TEST_REVERB);
    assert.equal(endpoint.origin, 'http://127.0.0.1:17864');
    assert.equal(endpoint.pathname, '/v1/audio/speech');
    const scriptPath = path.resolve(__dirname,
        '../Tampermonkey_scripts/ChatGPT Universal TTS Reader with Precision Navigation & Highlighting.js');
    const script = await fs.readFile(scriptPath, 'utf8');
    const requests = [];
    let statusChecks = 0;
    const context = await chromium.launchPersistentContext('', {channel:'msedge', headless:true, args:['--mute-audio','--disable-background-networking']});
    try {
        context.setDefaultTimeout(8000);
        await context.grantPermissions(['local-network-access'], {origin:'https://chatgpt.com'});
        await context.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.href === endpoint.origin + '/v1/models' && route.request().method() === 'GET') {
                statusChecks++;
                return route.continue();
            }
            if (url.href === endpoint.href && route.request().method() === 'POST') {
                const body = route.request().postDataJSON();
                requests.push(body);
                return route.continue();
            }
            if (url.origin === 'https://chatgpt.com' && url.pathname.startsWith('/c/')) {
                return route.fulfill({status:200, contentType:'text/html', body:
                    '<!doctype html><html><body><main><article data-message-author-role="assistant"><div class="markdown"><p style="margin-top:20px">The first sentence ends near a quiet garden beside the library. The second sentence has a garden path.</p></div></article></main></body></html>'});
            }
            return route.abort();
        });
        const page = await context.newPage();
        page.on('pageerror', e => console.error(e.message));
        page.on('requestfailed', r => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') console.error(r.url(),r.failure()); });
        page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
        await page.addInitScript(script);
        await page.addInitScript(() => {
            localStorage.setItem('ttsOverlayMode','open');
            window.__reverbObserved = {rates:[], highlights:[], stops:0};
            const play = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function(...args) {
                this.addEventListener('playing', () => window.__reverbObserved.rates.push(this.playbackRate), {once:true});
                this.addEventListener('pause', () => {
                    if (!this.ended) window.__reverbObserved.stops++;
                }, {once:true});
                return play.apply(this, args);
            };
            setInterval(() => {
                const word = document.querySelector('.tts-current-word');
                const range = CSS.highlights?.get('tts-current-word')?.values().next().value;
                const text = word?.textContent || range?.toString();
                if (text) window.__reverbObserved.highlights.push(text);
            }, 40);
        });
        await page.goto('https://chatgpt.com/c/reverb-smoke');
        await page.waitForSelector('#tts-voice-select');
        assert.ok(await page.isHidden('#tts-reverb-settings'));
        await page.selectOption('#tts-voice-select', 'en_female_narrator');
        await page.waitForSelector('#tts-reverb-settings');
        assert.equal(await page.inputValue('#tts-reverb-threads'), '16');
        assert.equal(await page.inputValue('#tts-reverb-idle'), '10');
        await page.selectOption('#tts-reverb-threads', '8');
        await page.selectOption('#tts-reverb-idle', '5');
        assert.equal(await page.textContent('#tts-reverb-args'), '-IdleMinutes 5 -Threads 8 -ChatGPTOrigins');
        assert.equal(statusChecks, 0);
        await page.click('#tts-reverb-check');
        await page.waitForFunction(() => ['Loaded','Idle (unloaded)'].includes(document.querySelector('#tts-reverb-status').textContent));
        assert.equal(statusChecks, 1);
        assert.equal(requests.length, 0);
        await page.locator('#tts-speed').fill('2.5');
        await page.locator('#tts-speed').blur();
        await page.keyboard.press('Shift+u');
        await page.locator('main p').click({position:{x:2,y:8}});
        await page.waitForFunction(() => window.__reverbObserved.rates.length > 0 &&
            new Set(window.__reverbObserved.highlights).size > 1, null, {timeout:20000});
        const result = await page.evaluate(() => window.__reverbObserved);
        assert.ok(result.rates[0] > 2 && result.rates[0] <= 2.25, JSON.stringify(result));
        assert.ok(new Set(result.highlights).size > 1, JSON.stringify(result));
        assert.ok(requests.length > 0);
        assert.ok(requests.every(r => r.model === 'reverb' && r.speed === 1 && r.input));
        assert.equal(requests[0].voice, 'en_female_narrator');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.__reverbObserved.stops === 1);
        assert.ok(requests.length <= 2, 'Unexpected request fanout');
        const beforeReload = requests.length;
        await page.reload();
        await page.waitForFunction(() => document.querySelector('#tts-voice-select')?.value === 'en_female_narrator');
        assert.equal(await page.locator('#tts-voice-select option[value="en_female_narrator"]').count(), 1);
        assert.equal(await page.inputValue('#tts-reverb-threads'), '8');
        assert.equal(await page.inputValue('#tts-reverb-idle'), '5');
        await page.selectOption('#tts-voice-select','');
        assert.ok(await page.isHidden('#tts-reverb-settings'));
        await page.reload();
        await page.waitForFunction(() => document.querySelector('#tts-voice-select')?.value === '');
        assert.equal(requests.length, beforeReload);
        console.log('PASS userscript Reverb loopback, playback at ' + result.rates[0] + 'x, highlights, stop, reload and deselection');
    } finally {
        await context.close();
    }
})().catch(error => { console.error(error); process.exitCode=1; });
