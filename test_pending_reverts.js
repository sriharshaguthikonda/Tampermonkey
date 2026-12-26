'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const edge = fs.readFileSync(path.join(__dirname,'edge-extension/modules/65-prewrap.js'),'utf8');
const script = fs.readFileSync(path.join(__dirname,'Tampermonkey_scripts',
    'ChatGPT Universal TTS Reader with Precision Navigation & Highlighting.js'),'utf8');
const begin = script.indexOf('        createEmptyProcessedParagraph() {');
const end = script.indexOf('        updateDiagnosticsPanel() {',begin);
assert.ok(begin > 0 && end > begin);
const userscript = 'Object.assign(window.__TTSNS.TTSReader, {' + script.slice(begin,end) + '});';
for (const source of [edge, userscript]) {
    const idleCallbacks = new Map();
    const unwrapCalls = [];
    let nextIdleId = 0;

    const requestIdleCallback = (fn) => { const id = nextIdleId++; idleCallbacks.set(id, fn); return id; };
    const cancelIdleCallback = (id) => { idleCallbacks.delete(id); };

    const reader = {
        pendingReverts: [],
        pendingRevertId: null,
        pendingRevertUsesIdle: false,
        currentWordSpan: null,
        processedParagraph: { element: null, originalHTML: '', wordSpans: [], usesCssHighlights: false },
        CONFIG: { DEFERRED_REVERT_IDLE_MS: 120 },
        unwrapWordSpans(element, spans) { unwrapCalls.push({ element, spans }); },
        clearCssWordHighlight() {}
    };

    const sandbox = { console, requestIdleCallback, cancelIdleCallback };
    sandbox.window = { __TTSNS: { TTSReader: reader }, requestIdleCallback, cancelIdleCallback };
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);
    assert.equal(typeof reader.deferProcessedParagraphRevert, 'function', 'module must attach to TTSReader');

    function makeParagraph(id) {
        return { id, isConnected: true, innerHTML: '<p>p' + id + '</p>', wordSpans: [{ w: 'a' + id }, { w: 'b' + id }] };
    }
    function deferSpanParagraph(element) {
        reader.processedParagraph = {
            element, originalHTML: element.innerHTML, wordSpans: element.wordSpans, usesCssHighlights: false
        };
        reader.deferProcessedParagraphRevert();
    }

    let peakPending = 0;
    for (let i = 0; i < 1000; i++) {
        const element = makeParagraph(i);
        deferSpanParagraph(element);
        peakPending = Math.max(peakPending, reader.pendingReverts.length);
    }
    assert.equal(idleCallbacks.size, 1, 'exactly one idle timer may be scheduled');
    assert.equal(unwrapCalls.length + reader.pendingReverts.length, 1000, 'every set remains accounted for');
    assert.ok(peakPending <= 50, 'pendingReverts peak must stay <= 50, saw ' + peakPending);

    reader.flushPendingReverts();
    assert.equal(reader.pendingReverts.length, 0, 'flush drains every pending revert');
    assert.equal(idleCallbacks.size, 0, 'no idle timers survive flush');
    assert.equal(unwrapCalls.length, 1000, 'each queued paragraph unwrapped exactly once');
    const counts = new Map();
    for (const call of unwrapCalls) counts.set(call.element, (counts.get(call.element) || 0) + 1);
    assert.equal(counts.size, 1000, 'every queued paragraph unwrapped');
    for (const count of counts.values()) assert.equal(count, 1, 'no paragraph unwrapped twice');

    const cssElement = makeParagraph(900001);
    reader.processedParagraph = { element: cssElement, originalHTML: '', wordSpans: [], usesCssHighlights: true };
    reader.deferProcessedParagraphRevert();
    assert.ok(!reader.pendingReverts.some(p => p.element === cssElement), 'CSS-only paragraph must not be queued');
    reader.flushPendingReverts();
    assert.equal(unwrapCalls.length, 1000, 'CSS-only paragraph never unwrapped');
    assert.equal(idleCallbacks.size, 0, 'CSS-only path leaves no timer behind');

    const active = makeParagraph(900002);
    deferSpanParagraph(active);
    reader.processedParagraph = {
        element: active, originalHTML: active.innerHTML, wordSpans: active.wordSpans, usesCssHighlights: false
    };
    function runIdle() {
        for (const [id,fn] of [...idleCallbacks]) {
            idleCallbacks.delete(id);
            fn();
        }
    }
    runIdle();
    assert.ok(!unwrapCalls.some(c => c.element === active), 'stale revert must not unwrap the active element');
    assert.equal(idleCallbacks.size, 0, 'delayed revert leaves no timers');
    assert.equal(unwrapCalls.length, 1000, 'only the 1000 flushed paragraphs were unwrapped');

    const detached = makeParagraph(900003);
    deferSpanParagraph(detached);
    detached.isConnected=false;
    runIdle();
    assert.equal(unwrapCalls.length,1000);
    assert.equal(reader.pendingReverts.length,0);
    assert.equal(idleCallbacks.size,0);
    console.log('PASS 1000 deferred paragraphs, peak',peakPending,'remaining',reader.pendingReverts.length);
}
