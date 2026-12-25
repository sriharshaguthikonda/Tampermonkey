#!/usr/bin/env node
// Why does isolated Edge report start and end for a voice but no word boundary?
// One short utterance per configuration, each in a fresh browser.
// Variants B and C drop the mute safeguard, so run it where a brief sound is acceptable.
//   node native-host/diag-speech-events.cjs
'use strict';
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TEXT = 'The quiet library has a small window overlooking the trees beside a winding river path.';
const BASE_ARGS = ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-pipe'];
// Chromium's TextToSpeech.Event enumeration, as recorded in TtsControllerImpl::OnTtsEvent.
const ENUM = { start: 0, end: 1, word: 2, error: 7, cancelled: 6, interrupted: 5 };
const CONFIGS = [
    { id: 'A', mode: 'ava', volume: 0.00001 },
    { id: 'B', mode: 'ava', volume: 1 },
    { id: 'C', mode: 'ava', volume: 0.00001, noMute: true },
    { id: 'D', mode: 'ava', volume: 0.00001, sync: true },
    { id: 'E', mode: 'local', volume: 0.00001 },
    { id: 'F', mode: 'ava', volume: 0.00001, handlers: 'events' },
    { id: 'G', mode: 'ava', volume: 0.00001, persistent: true },
    { id: 'H', mode: 'multilingual', volume: 0.00001 }
];
const LAUNCH = { channel: 'msedge', headless: true, ignoreDefaultArgs: true, timeout: 60000 };

const PAGE_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>tts-diag</title></head><body>
<button id="start">start</button><script>
window.__run = function (cfg) {
  const ev = { counts: { start: 0, boundary: 0, end: 0, error: 0 }, chars: [], tDispatch: null, tStart: null, tEnd: null,
    error: null, voice: null, timedOut: false, visibility: document.visibilityState };
  let settle; const done = new Promise(r => { settle = r; });
  const finish = () => { clearTimeout(wd); settle(ev); };
  const wd = setTimeout(() => { ev.timedOut = true; finish(); }, 30000);
  const pick = mode => new Promise(resolve => {
    const find = () => {
      const voices = speechSynthesis.getVoices() || [];
      if (mode === 'ava') return voices.find(v => /ava/i.test(v.name) && !/multilingual/i.test(v.name)) || null;
      if (mode === 'multilingual') return voices.find(v => /ava/i.test(v.name) && /multilingual/i.test(v.name)) || null;
      return voices.find(v => v.localService && /david/i.test(v.name)) || voices.find(v => v.localService && /^en/i.test(v.lang || '')) || null;
    };
    const done = v => { clearInterval(timer); clearTimeout(limit); speechSynthesis.onvoiceschanged = null; resolve(v); };
    const check = () => { const v = find(); if (v) done(v); };
    const timer = setInterval(check, 250), limit = setTimeout(() => done(null), 20000);
    speechSynthesis.onvoiceschanged = check; check();
  });
  (async () => {
    const voice = await pick(cfg.mode);
    if (!voice) { ev.error = 'no-voice'; finish(); return; }
    ev.voice = { name: voice.name, uri: voice.voiceURI, lang: voice.lang, local: !!voice.localService, def: !!voice.default };
    const u = new SpeechSynthesisUtterance(${JSON.stringify(TEXT)});
    u.voice = voice; u.lang = voice.lang || 'en-US'; u.rate = 2; u.pitch = 1; u.volume = cfg.volume;
    const onStart = () => { ev.counts.start++; ev.tStart ??= performance.now(); };
    const onBoundary = e => { ev.counts.boundary++; if (ev.chars.length < 5) ev.chars.push(e.charIndex); };
    const onEnd = () => { ev.counts.end++; ev.tEnd ??= performance.now(); finish(); };
    const onError = e => { ev.counts.error++; ev.error = String((e && e.error) || e); finish(); };
    if (cfg.handlers === 'events') {
      u.addEventListener('start', onStart); u.addEventListener('boundary', onBoundary);
      u.addEventListener('end', onEnd); u.addEventListener('error', onError);
    } else { u.onstart = onStart; u.onboundary = onBoundary; u.onend = onEnd; u.onerror = onError; }
    const speak = () => { ev.tDispatch = performance.now(); speechSynthesis.speak(u); };
    if (cfg.sync) speak();
    else { speechSynthesis.cancel(); setTimeout(speak, 300); }
  })().catch(e => { ev.error = 'page-error:' + (e && e.message || e); finish(); });
  return done;
};
document.getElementById('start').addEventListener('click', () => { window.__trial = window.__run(window.__config); });
</script></body></html>`;

async function histogram(session) {
    if (!session) return null;
    try {
        const reply = await session.send('Browser.getHistograms', { query: 'TextToSpeech.Event' });
        const entry = (reply.histograms || []).find(h => h.name === 'TextToSpeech.Event');
        if (!entry) return 'absent';
        const count = value => (entry.buckets || []).filter(b => b.low <= value && value < b.high).reduce((sum, b) => sum + b.count, 0);
        return { start: count(ENUM.start), end: count(ENUM.end), word: count(ENUM.word), error: count(ENUM.error) };
    } catch { return 'unavailable'; }
}
const show = h => h && typeof h === 'object' ? `${h.start}/${h.end}/${h.word}` : String(h);
function verdict(ev, delta) {
    if (ev.counts.boundary > 0) return 'words-reach-page';
    if (!delta) return 'unknown';
    if (delta.word > 0) return 'words-lost-after-controller';
    return 'words-never-generated';
}

(async () => {
    const server = http.createServer((req, res) => { res.writeHead(200, {'Content-Type': 'text/html'}); res.end(PAGE_HTML); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/`;
    const summary = [];
    let startedAny = false;
    for (const cfg of CONFIGS) {
        let browser = null, context = null, profile = null, ev = null, delta = null, note = '';
        try {
            const options = { ...LAUNCH, args: cfg.noMute ? BASE_ARGS : BASE_ARGS.concat('--mute-audio') };
            if (cfg.persistent) {
                profile = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-speech-diag-'));
                context = await chromium.launchPersistentContext(profile, options);
            } else {
                browser = await chromium.launch(options);
                context = await browser.newContext();
            }
            const page = await context.newPage();
            await page.goto(url, { timeout: 30000 });
            let session = null;
            try { session = browser ? await browser.newBrowserCDPSession() : await context.newCDPSession(page); } catch { session = null; }
            const before = await histogram(session);
            const agent = await page.evaluate(() => navigator.userAgent);
            const edge = (agent.match(/Edg\/[\d.]+/) || ['?'])[0];
            await page.evaluate(c => { window.__config = c; }, cfg);
            await page.click('#start');
            ev = await page.evaluate(() => window.__trial);
            const after = await histogram(session);
            delta = before && after && typeof before === 'object' && typeof after === 'object'
                ? { start: after.start - before.start, end: after.end - before.end, word: after.word - before.word } : null;
            const v = ev.voice || {};
            console.log(`${cfg.id} | ${edge} | visibility:${ev.visibility} | voice:${v.name || '-'} uri:${v.uri || '-'} ${v.lang || '-'} local:${v.local} default:${v.def}` +
                ` | start/boundary/end/error=${ev.counts.start}/${ev.counts.boundary}/${ev.counts.end}/${ev.counts.error} firstCharIndex=[${ev.chars.join(',')}]` +
                ` | dispatch-to-start:${ev.tDispatch != null && ev.tStart != null ? Math.round(ev.tStart - ev.tDispatch) : '-'}ms` +
                ` start-to-end:${ev.tStart != null && ev.tEnd != null ? Math.round(ev.tEnd - ev.tStart) : '-'}ms` +
                ` | histogram before=${show(before)} delta=${show(delta)} | error:${ev.error || '-'}${ev.timedOut ? ' TIMED OUT' : ''} | ${verdict(ev, delta)}`);
            startedAny ||= ev.counts.start > 0;
            summary.push(`${cfg.id} | ${v.name || (ev.error === 'no-voice' ? 'SKIPPED' : '-')} | local:${v.local ?? '-'} | boundaries:${ev.counts.boundary}` +
                ` | start-to-end:${ev.tStart != null && ev.tEnd != null ? Math.round(ev.tEnd - ev.tStart) : '-'}ms | histogram delta S/E/W:${show(delta)} | ${verdict(ev, delta)}`);
        } catch (e) {
            note = String(e && e.message ? e.message.split('\n')[0] : e);
            console.log(`${cfg.id} | FAILED: ${note}`);
            summary.push(`${cfg.id} | FAILED: ${note.slice(0, 80)}`);
        } finally {
            if (ev) await (async () => { try { await (context && context.pages()[0] ? context.pages()[0].evaluate(() => window.speechSynthesis.cancel()) : null); } catch { /* closing anyway */ } })();
            try { if (browser) await browser.close(); else if (context) await context.close(); } catch { /* already gone */ }
            if (profile) fs.rmSync(profile, { recursive: true, force: true });
        }
    }
    await new Promise(r => server.close(r));
    console.log('--- summary (histogram delta is START/END/WORD counted inside the browser TTS controller) ---');
    for (const line of summary) console.log(line);
    process.exitCode = startedAny ? 0 : 1;
})().catch(e => { console.error('FATAL ' + (e && e.stack || e)); process.exitCode = 1; });
