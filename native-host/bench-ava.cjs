#!/usr/bin/env node
// Ava speaking-rate benchmark: does a rate above 2x make an online natural voice
// faster, how long are punctuation pauses, and how much idle time sits between
// queued utterances? Read-only: disposable headless Edge, neutral text, loopback page.
//   node native-host/bench-ava.cjs [--rates 1,1.5,2,2.5,3,4] [--short-only] [--long-rates 2,3] [--pairs 3] [--voice SUBSTRING] [--out FILE]
//   node native-host/bench-ava.cjs --report FILE  (re-check a saved run from its events, no browser; prints the same tables, writes nothing)
// Set PLAYWRIGHT_PATH to a local playwright package if it is not installed here.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = process.argv.includes('--report') ? {} : require(process.env.PLAYWRIGHT_PATH || 'playwright');
const argv = process.argv.slice(2);
function arg(name, dflt) {
    const i = argv.indexOf('--' + name);
    if (i === -1) return dflt;
    return i + 1 < argv.length ? argv[i + 1] : dflt;
}
const RATES = String(arg('rates', '1,1.5,2,2.5,3,4')).split(',').map(Number);
const SHORT_ONLY = argv.includes('--short-only');
const LONG_RATES = SHORT_ONLY ? [] : String(arg('long-rates', '2,3')).split(',').map(Number);
const PAIRS = Number(arg('pairs', 3));
const VOICE_SUB = arg('voice', '');
const REPORT_AT = argv.indexOf('--report');
const REPORT_FILE = REPORT_AT === -1 ? null : argv[REPORT_AT + 1];
let REPORT = null;
if (REPORT_AT !== -1) {
    try { REPORT = JSON.parse(fs.readFileSync(REPORT_FILE || '', 'utf8')); }
    catch (e) { console.error('REPORT cannot read ' + REPORT_FILE + ': ' + e.message); process.exit(2); }
}
const STAMP = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
const OUT = path.resolve(arg('out', path.join('docs', 'Research', 'tts-speed-ava', 'ava-bench-' + STAMP + '.json')));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const WORDS = s => s.split(/\s+/).filter(Boolean).length;
const S = 'The quiet library has a small window overlooking the trees beside a winding river path.';
const L = 'Spring begins slowly in the garden, when the soil thaws and the first green shoots push through the cool ground, and the gardener waits patiently. Summer arrives with warmth, filling the beds with roses, lavender, and tall sunflowers that turn slowly toward the bright light. In autumn, the leaves turn gold and amber, falling across the paths in quiet drifts, while the garden settles into a slower rhythm. Winter covers everything with frost, and the bare stems stand still under a pale sky, waiting beneath the quiet snow. Each season leaves the garden changed, yet the same quiet promise returns every year.';
const P = 'The library, which is quiet, has a small window that overlooks the trees beside the winding river.';
const Q = 'The library which is quiet has a small window that overlooks the trees beside the winding river.';
const T_SENTS = L.split(/(?<=\.)\s+/).filter(Boolean);
const root = path.join(__dirname, '..');
const PAGE = '<!doctype html><meta charset="utf-8"><title>ava-bench</title><button id="start">start</button>';
const med = xs => { const a = xs.filter(x => x != null).sort((x, y) => x - y), h = a.length >> 1; return a.length ? (a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2) : null; };
const r2 = x => x == null ? null : Number(x.toFixed(2));
const show = x => x == null ? '-' : r2(x);
async function withTimeout(promise, ms) {
    let timer;
    try {
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('node-timeout')), ms);
        });
        return await Promise.race([promise, timeout]);
    } finally { clearTimeout(timer); }
}

function validate(tr, passage, multi = false) {
    if (!tr || tr.timedOut) return tr ? 'watchdog-timeout' : 'node-timeout';
    if (tr.substituted) return 'voice-unavailable-or-substituted';
    if (!tr.tStart) return 'no-start-event';
    if (tr.words !== WORDS(passage)) return 'boundary-count-' + tr.words + '-expected-' + WORDS(passage);
    if (!multi) {
        const idx = tr.boundaries.map(b => b.charIndex);
        for (let i = 1; i < idx.length; i++) if (!(idx[i] > idx[i - 1])) return 'charIndex-not-ascending';
    }
    if (!tr.tEnd) return 'no-end-event';
    if (tr.errors.length) return 'error-event:' + (tr.errors[0].error || 'unknown');
    if (tr.tEnd - tr.tStart < 200) return 'start-to-end-under-200ms';
    return null;
}
function record(tr, passage, rate) {
    const has = (...xs) => xs.every(x => x != null);
    return { passage, rate, assignedRate: tr.assignedRate ?? null, valid: !tr.invalidReason, invalidReason: tr.invalidReason || null,
        startToEnd: has(tr.tStart, tr.tEnd) ? tr.tEnd - tr.tStart : null,
        dispatchToStart: has(tr.tDispatch, tr.tStart) ? tr.tStart - tr.tDispatch : null,
        dispatchToEnd: has(tr.tDispatch, tr.tEnd) ? tr.tEnd - tr.tDispatch : null,
        firstToLastWord: has(tr.tFirstWord, tr.tLastWord) ? tr.tLastWord - tr.tFirstWord : null,
        words: tr.words, boundaries: tr.boundaries || [], errors: tr.errors || [], utterances: tr.utterances || null };
}

function report(trials, rates, longRates) {
    const valid = label => trials.filter(t => t.passage === label && t.valid);
    const at = (label, rate) => valid(label).filter(t => t.rate === rate);
    const stat = (rows, key) => ({ med: med(rows.map(t => t[key])), min: rows.length ? Math.min(...rows.map(t => t[key])) : null,
        max: rows.length ? Math.max(...rows.map(t => t[key])) : null });
    console.log('');
    console.log('| passage | rate | valid/total | median start-to-end ms | min | max | median dispatch-to-start | median first-to-last word |');
    console.log('|---|---|---|---|---|---|---|---|');
    const summary = {};
    for (const [label, rs] of [['S', rates], ['L', [...longRates, 1]]]) for (const rate of rs) {
        const rows = at(label, rate), all = trials.filter(t => t.passage === label && t.rate === rate);
        if (!all.length) continue;
        const se = stat(rows, 'startToEnd');
        summary[label + '@' + rate] = { valid: rows.length, total: all.length, ...se,
            dispatchToStart: med(rows.map(t => t.dispatchToStart)), firstToLastWord: med(rows.map(t => t.firstToLastWord)) };
        console.log('| ' + label + ' | ' + rate + ' | ' + rows.length + '/' + all.length + ' | ' + show(se.med) + ' | ' + show(se.min) +
            ' | ' + show(se.max) + ' | ' + show(summary[label + '@' + rate].dispatchToStart) + ' | ' + show(summary[label + '@' + rate].firstToLastWord) + ' |');
    }
    for (const label of ['S', 'L']) {
        const base = med(at(label, 1).map(t => t.startToEnd)), two = med(at(label, 2).map(t => t.startToEnd));
        for (const rate of new Set(trials.filter(t => t.passage === label && t.valid).map(t => t.rate))) {
            const m = med(at(label, rate).map(t => t.startToEnd));
            if (base && m) console.log(label + ' rate ' + rate + ': effective speed ' + r2(base / m) + 'x' +
                (two ? ', gain over 2x ' + r2(two / m - 1) : ''));
        }
    }
    if (!trials.some(t => t.passage !== 'S')) {
        console.log('INVALID ' + trials.filter(t => !t.valid).length);
        return summary;
    }
    const p = med(valid('P').map(t => t.startToEnd)), q = med(valid('Q').map(t => t.startToEnd));
    if (p != null && q != null) {
        console.log('PAUSE P (2 commas) ' + r2(p) + ' ms vs Q (none) ' + r2(q) + ' ms: ' + r2(p - q) + ' ms, ' + r2((p - q) / p * 100) + '% of P');
    }
    const comma = [], plain = [];
    for (const t of valid('P')) for (let i = 1; i < t.boundaries.length; i++) {
        const a = t.boundaries[i - 1];
        (P[a.charIndex + a.charLength] === ',' ? comma : plain).push(t.boundaries[i].t - a.t);
    }
    console.log('PAUSE word gap after a comma: median ' + show(med(comma)) + ' ms (n=' + comma.length + ') vs ' + show(med(plain)) + ' ms elsewhere (n=' + plain.length + ')');
    const single = med(valid('L').filter(t => t.rate === 2).map(t => t.startToEnd));
    for (const t of valid('T')) {
        const gaps = t.utterances.slice(1).map((s, i) => s.start - t.utterances[i].end), sum = gaps.reduce((a, b) => a + b, 0);
        const total = t.dispatchToEnd;
        console.log('BETWEEN-UTTERANCES gaps ' + gaps.map(r2).join(', ') + ' | sum ' + r2(sum) + ' of ' + r2(total) + ' ms | single L at 2x ' +
            show(single) + ' | optimistic factor ' + (total > sum ? r2(total / (total - sum)) : '-') + 'x');
    }
    const invalid = trials.filter(t => !t.valid);
    console.log('INVALID ' + invalid.length);
    for (const t of invalid) console.log('  ' + t.passage + ' rate=' + t.rate + ': ' + t.invalidReason);
    return summary;
}

(async () => {
    if (REPORT) {
        const env = REPORT.environment || {}, saved = env.passages || {};
        console.log('REPORT ' + REPORT_FILE + ' saved ' + env.date + ' voice ' + (env.voice || {}).name);
        const trials = (REPORT.trials || []).map(tr => {
            const multi = tr.passage === 'T', text = multi ? saved.L : saved[tr.passage];
            const v = { words: tr.boundaries.length, boundaries: tr.boundaries, errors: tr.errors || [],
                tStart: typeof tr.startToEnd === 'number' ? 1 : undefined, tEnd: typeof tr.startToEnd === 'number' ? 1 + tr.startToEnd : undefined };
            const reason = tr.errors && tr.errors.length ? 'error-event:' + (tr.errors[0].error || 'unknown')
                : (multi && tr.utterances && tr.utterances.some(s => s.start == null || s.end == null)) ? 'missing-utterance-event'
                : validate(v, text, multi);
            return { ...tr, words: v.words, valid: reason == null, invalidReason: reason };
        });
        report(trials, env.rates || RATES, env.longRates || LONG_RATES);
        return;
    }
    const server = http.createServer((req, res) => { res.writeHead(200, {'Content-Type': 'text/html'}); res.end(PAGE); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    // Standard Playwright defaults exposed only the local voices on this machine.
    const browser = await chromium.launch({ channel: 'msedge', headless: true, ignoreDefaultArgs: true, timeout: 60000,
        args: ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-pipe', '--mute-audio'] });
    let page = null;
    const trials = [];
    let voice = null;
    const edgeVersion = browser.version();
    try {
        page = await (await browser.newContext()).newPage();
        await page.goto(url);
        await page.addScriptTag({ path: path.join(root, 'edge-extension', 'modules', '00-namespace.js') });
        await page.addScriptTag({ path: path.join(root, 'edge-extension', 'modules', '40-voice.js') });
        await page.evaluate(() => {
            const r = window.__TTSNS.TTSReader, syn = window.speechSynthesis;
            r.CONFIG.VOICE_URI = '';
            r.logPlaybackGuardEvent = () => {}; // The standalone probe has no playback coordinator.
            const pick = sub => {
                const voices = syn.getVoices() || [];
                if (sub) return voices.find(v => (v.name || '').includes(sub)) || null;
                return r.findAutoPreferredBrowserAvaVoice(voices)
                    || voices.find(v => /ava/i.test(v.name || '') && !/multilingual/i.test(v.name || '')) || null;
            };
            window.__pickVoice = pick;
            // Every speak() runs from the click on #start, which keeps user activation.
            document.getElementById('start').addEventListener('click', () => {
                const cfg = window.__trialConfig, done = window.__trialDone;
                window.__trialConfig = window.__trialDone = null;
                if (cfg && done) done(window.__trial(cfg));
            });
            window.__trial = cfg => new Promise(resolve => {
                const chosen = cfg.voiceName ? (syn.getVoices() || []).find(v => v.name === cfg.voiceName) : null;
                r.CONFIG.VOICE_URI = cfg.explicit && chosen ? chosen.voiceURI : '';
                r.CONFIG.SPEECH_RATE = cfg.rate;
                if (!chosen || (cfg.explicit && r.resolvePreferredVoice()?.voiceURI !== chosen.voiceURI)) {
                    resolve({timedOut:false, substituted:true, errors:[], boundaries:[], words:0});
                    return;
                }
                const assigned = chosen ? r.getSafeSpeechRate(chosen) : null;
                const boundaries = [], errors = [];
                const slots = cfg.sentences ? cfg.sentences.map(() => ({ start: null, end: null })) : null;
                const state = { assignedRate: assigned, words: 0, boundaries, errors, utterances: slots, timedOut: false };
                let ended = false;
                const finish = () => {
                    if (ended) return;
                    ended = true;
                    clearTimeout(watchdog);
                    resolve(state);
                };
                const watchdog = setTimeout(() => { state.timedOut = true; finish(); }, 90000);
                const make = (text, slot) => {
                    const u = new SpeechSynthesisUtterance(text);
                    if (chosen) { u.voice = chosen; u.lang = chosen.lang; }
                    u.rate = assigned ?? cfg.rate; u.pitch = 1; u.volume = 0.00001;
                    u.onstart = () => {
                        const t = performance.now();
                        state.tStart ??= t;
                        if (slot != null) slots[slot].start = t;
                    };
                    u.onboundary = e => {
                        // SAPI emits a sentence event before its first word.
                        if (e.name === 'sentence') return;
                        const t = performance.now();
                        boundaries.push({ t, name:e.name, charIndex: e.charIndex, charLength: e.charLength, elapsedTime: e.elapsedTime });
                        state.words = boundaries.length;
                        state.tFirstWord ??= t;
                        state.tLastWord = t;
                    };
                    const endedSlot = t => {
                        state.tEnd = t;
                        if (slot != null) slots[slot].end = t;
                        if (!slots || slots.every(s => s.end != null)) finish();
                    };
                    u.onend = () => endedSlot(performance.now());
                    u.onerror = e => { errors.push({ t: performance.now(), error: e.error }); endedSlot(performance.now()); };
                    return u;
                };
                syn.cancel();
                setTimeout(() => {
                    state.tDispatch = performance.now();
                    if (cfg.sentences) cfg.sentences.forEach((s, i) => syn.speak(make(s, i)));
                    else syn.speak(make(cfg.text));
                }, 300);
            });
        });
        const info = await withTimeout(page.evaluate(sub => new Promise(resolve => {
            const syn = window.speechSynthesis;
            const finish = () => {
                clearInterval(timer); clearTimeout(limit); syn.onvoiceschanged = null;
                const v = window.__pickVoice(sub), r = window.__TTSNS.TTSReader;
                resolve({ found: !!v, name: v ? v.name : null, voiceURI: v ? v.voiceURI : null, lang: v ? v.lang : null,
                    localService: v ? v.localService : null, default: v ? !!v.default : null,
                    preferred: (r.resolvePreferredVoice() || {}).name || null,
                    voices: (syn.getVoices() || []).map(x => x.name) });
            };
            const check = () => { if (window.__pickVoice(sub)) finish(); };
            const timer = setInterval(check, 250), limit = setTimeout(finish, 20000);
            syn.onvoiceschanged = check;
            check();
        }), VOICE_SUB), 25000).catch(() => null);
        if (!info || !info.found) {
            console.log('NO_AVA ' + JSON.stringify(info ? info.voices : 'voices-timeout'));
            process.exitCode = 2;
            return;
        }
        voice = info;
        console.log('EDGE ' + edgeVersion + ' | ' + process.platform + ' ' + process.arch + ' | ' + new Date().toISOString());
        console.log('VOICE name=' + info.name + ' uri=' + info.voiceURI + ' lang=' + info.lang + ' localService=' + info.localService +
            ' default=' + info.default + ' resolver=' + info.preferred);
        console.log('WORDS S=' + WORDS(S) + ' L=' + WORDS(L) + ' P=' + WORDS(P) + ' Q=' + WORDS(Q) + ' T=' + T_SENTS.length + ' sentences');
        const trial = async cfg => {
            const done = page.evaluate(() => new Promise(resolve => { window.__trialDone = resolve; }));
            await page.evaluate(c => { window.__trialConfig = c; }, { voiceName: info.name, explicit: Boolean(VOICE_SUB), ...cfg });
            await page.click('#start');
            return withTimeout(done, 100000).catch(() => null);
        };
        const add = async (label, rate, cfg, text) => {
            let tr = null;
            try { tr = await trial(cfg); } catch { tr = null; }
            tr ??= { words: 0, boundaries: [], errors: [] };
            tr.invalidReason ??= tr.errors.length ? 'error-event:' + tr.errors[0].error
                : (tr.utterances && tr.utterances.some(s => s.start == null || s.end == null)) ? 'missing-utterance-event'
                : validate(tr, text, !!cfg.sentences);
            trials.push(record(tr, label, rate));
        };
        await trial({ text: S, rate: 1 }); // warm-up, discarded
        for (let pair = 0; pair < PAIRS; pair++) {
            const order = RATES.slice().sort(() => Math.random() - 0.5);
            for (const rate of order) await add('S', rate, { text: S, rate }, S);
            if (SHORT_ONLY) continue;
            // One long passage at 1x is enough; the others take about half a minute each.
            const long = LONG_RATES.slice().sort(() => Math.random() - 0.5);
            if (pair === 0) long.push(1);
            for (const rate of long) await add('L', rate, { text: L, rate }, L);
            await add('P', 2, { text: P, rate: 2 }, P);
            await add('Q', 2, { text: Q, rate: 2 }, Q);
            await add('T', 2, { sentences: T_SENTS, rate: 2 }, L);
        }
    } finally {
        try { if (page) await page.evaluate(() => window.speechSynthesis.cancel()); } catch { /* already gone */ }
        await browser.close();
        await new Promise(r => server.close(r));
    }
      const summary = report(trials, RATES, LONG_RATES);
      const at = (label, rate) => trials.filter(t => t.passage === label && t.valid && t.rate === rate);
    fs.writeFileSync(OUT, JSON.stringify({ environment: { edgeVersion, platform: process.platform + ' ' + process.arch,
        date: new Date().toISOString(), voice, rates: RATES, longRates: LONG_RATES, pairs: PAIRS, passages: { S, L, P, Q, T: T_SENTS } }, trials, summary }, null, 2));
    console.log('OUT ' + OUT);
    if (![1, 2, 3].every(rate => at('S', rate).length >= 3)) process.exitCode = 3;
})().catch(e => { console.error('FATAL ' + (e && e.stack || e)); process.exitCode = 1; });
