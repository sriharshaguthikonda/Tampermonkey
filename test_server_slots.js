// test_server_slots.js — self-contained regression test for issue 11 (synthesis slot accounting)
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const SRC = 'edge-extension/background.js';
const src = fs.readFileSync(SRC, 'utf8');
const cut = src.indexOf('const BASE_DEFAULT_SETTINGS');
assert.ok(cut > 0);
const timers = new Set();
const timerDelays = new Map();
const calls = [];
const sandbox = {
  console: { debug() {}, log() {}, warn() {}, error() {} }, URL, AbortController,
  setTimeout(fn, delay) { timers.add(fn); timerDelays.set(fn, delay); return fn; },
  clearTimeout(fn) { assert.ok(timers.delete(fn), 'timer cleared exactly once'); timerDelays.delete(fn); },
  performance: { now: () => Date.now() }, btoa: (s) => Buffer.from(s, 'binary').toString('base64'), importScripts() {},
  chrome: { storage: { local: { get: (k, cb) => cb({}), set: (v, cb) => cb && cb() }, session: { setAccessLevel: () => Promise.resolve() } } },
  fetch: (url, opts) => new Promise((resolve, reject) => {
    const call = { url, body: JSON.parse(opts.body) }; calls.push(call);
    const onAbort = () => reject(new Error('aborted'));
    if (opts.signal && opts.signal.aborted) return onAbort();
    if (opts.signal) opts.signal.addEventListener('abort', onAbort, { once: true });
    call.httpError = () => resolve({ok:false,status:503});
    call.ok = (n) => resolve(pcm(n)); call.fail = (e) => reject(new Error(e));
  })
};
function pcm(n) { const bytes = new Uint8Array(n).fill(n); return { ok: true, status: 200,
  headers: { get: (h) => (h === 'X-Audio-Sample-Rate' ? '24000' : String(n)) },
  body: { getReader: () => { let done = false; return { read: async () => { if (done) return { done: true }; done = true; return { done: false, value: bytes }; } }; } } }; }
const ctx = vm.createContext(sandbox);
vm.runInContext(src.slice(0, cut).replace("import './coordinator.js';", '') + `
  const acquire = acquireSynthesisSlot, release = releaseSynthesisSlot;
  let acquisitions = 0, releases = 0;
  acquireSynthesisSlot = async () => { await acquire(); acquisitions++; check(activeSynthesisCount); };
  releaseSynthesisSlot = () => { releases++; release(); check(activeSynthesisCount); };
  globalThis.api = {
    synthesizeServerTts, cancelServerRequest, MAX: MAX_CONCURRENT_SYNTHESIS,
    state: () => ({active: activeSynthesisCount, queued: synthesisWaitQueue.length,
      tracked: activeServerSynthesisRequests.size, acquisitions, releases})
  };
`, ctx, { filename: SRC });
sandbox.check = count => assert.ok(count >= 0 && count <= 2, 'capacity invariant');
const api = sandbox.api;
function expectState(active, queued, tracked, acquired, released) {
  assert.deepEqual({...api.state()}, {active, queued, tracked, acquisitions: acquired, releases: released});
  assert.equal(timers.size, tracked);
}
const flush = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const req = (text, id) => api.synthesizeServerTts({ text, requestId: id, ownerTabId: 7 });
const started = () => calls.map((c) => c.body.text);
async function main() {
  assert.equal(api.MAX, 2);
  calls.length = 0;
  const warm = req('warm line', 'warm'); await flush(); calls[0].ok(4);
  assert.equal((await warm).audioLength, 4);            // cache now warm, slots idle
  expectState(0, 0, 0, 1, 1);
  calls.length = 0;
  const a = req('miss-a', 'a'), b = req('miss-b', 'b'); await flush();
  assert.deepEqual(started(), ['miss-a', 'miss-b']);     // both slots occupied by deferred misses
  const w = req('warm line', 'w'), c = req('miss-c', 'c'), d = req('miss-d', 'd'); await flush();
  assert.equal(calls.length, 2);
  expectState(2, 3, 5, 3, 1);                   // warm hit + two misses parked behind the limiter
  assert.equal(api.cancelServerRequest('a'), true);
  await assert.rejects(a, /aborted/);
  await flush();
  assert.deepEqual(started(), ['miss-a', 'miss-b', 'miss-c']);
  expectState(2, 1, 3, 5, 3);
  calls[1].fail('server 500');
  await assert.rejects(b, /server 500/);
  await flush();
  assert.equal((await w).timing.cacheHit, true);         // queued warm hit served from cache, no fetch
  expectState(2, 0, 2, 6, 4);
  assert.deepEqual(started(), ['miss-a', 'miss-b', 'miss-c', 'miss-d']);
  assert.equal(api.state().queued, 0);
  calls[2].ok(8); calls[3].ok(8);
  const [rc, rd] = await Promise.all([c, d]);
  assert.equal(rc.pcmBase64, Buffer.alloc(8, 8).toString('base64'));
  assert.equal(rd.audioLength, 8);
  expectState(0, 0, 0, 6, 6);  // no request or capacity leak
  // A second wave exercises both slots after cancellation and a cache hit.
  calls.length = 0;
  const e = req('miss-e', 'e'), f = req('miss-f', 'f'), g = req('miss-g', 'g'); await flush();
  assert.deepEqual(started(), ['miss-e', 'miss-f']);      // both slots recover: exactly two fresh misses run at once
  expectState(2, 1, 3, 8, 6);
  calls[0].ok(2); await e; await flush();
  assert.deepEqual(started(), ['miss-e', 'miss-f', 'miss-g']);
  calls[2].ok(4); calls[1].ok(4);
  await Promise.all([f, g]); await flush();
  expectState(0, 0, 0, 9, 9);
  const timeout = req('timeout', 'timeout');
  await flush();
  [...timers][0]();
  await assert.rejects(timeout, /aborted/);
  expectState(0, 0, 0, 10, 10);
  // Empty or truncated PCM must never become a successful cache hit.
  for (const bytes of [0, 3]) {
    const bad = req('retry same text', 'bad' + bytes);
    await flush();
    calls.at(-1).ok(bytes);
    await assert.rejects(bad, /Invalid server PCM/);
  }
  const good = req('retry same text', 'good');
  await flush();
  calls.at(-1).ok(4);
  assert.equal((await good).audioLength, 4);
  expectState(0, 0, 0, 13, 13);
  const http = req('unavailable', 'http');
  await flush();
  calls.at(-1).httpError();
  await assert.rejects(http, /503/);
  expectState(0, 0, 0, 14, 14);
  // #21 also applies to the new worker-side authorization read. A stalled
  // sync read must time out without sending text or retaining a slot.
  sandbox.getProfileFromUrl = () => 'local';
  let resolveSettings;
  sandbox.chrome.storage.sync = {get:() => new Promise(resolve => { resolveSettings = resolve; })};
  const before = calls.length;
  const stalled = api.synthesizeServerTts({text:'Never send', sourceUrl:'http://localhost/',
    requestId:'settings', voiceId:'custom/fixture/0'});
  await flush();
  expectState(1, 0, 1, 15, 14);
  [...timers][0]();
  await assert.rejects(stalled, /aborted/);
  resolveSettings({settingsByProfile:{local:{voiceUri:'server:custom/fixture/0'}}});
  await flush();
  assert.equal(calls.length,before);
  expectState(0, 0, 0, 15, 15);
  sandbox.chrome.storage.sync.get = async () => ({settingsByProfile:{local:{voiceUri:'server:custom/fixture/0'}}});
  let spoken;
  sandbox.TTSServers = {
    resolve:async () => ({record:{preset:'reverb',template:'{}'},voice:'speaker'}),
    validate:() => {},
    speak:async (record, voice, text, speed) => { spoken = {record, voice, text, speed, deadline:[...timerDelays.values()][0]}; return {bytes:new Uint8Array([1,2]),encoded:true}; }
  };
  const reverb = await api.synthesizeServerTts({text:'hello', sourceUrl:'http://localhost/',
    requestId:'reverb', voiceId:'custom/fixture/0', speed:3});
  assert.equal(spoken.speed,1);
  assert.equal(spoken.deadline,60000);
  assert.equal(reverb.reverb,true);
  assert.equal(reverb.submittedSpeed,1);
  assert.equal(timers.size,0);
  sandbox.TTSServers.resolve = async () => ({record:{preset:'openai',template:'{"speed":"$speed"}'},voice:'speaker'});
  const other = await api.synthesizeServerTts({text:'hello', sourceUrl:'http://localhost/',
    requestId:'other', voiceId:'custom/fixture/0', speed:3});
  assert.equal(spoken.speed,2);
  assert.equal(spoken.deadline,12000);
  assert.equal(other.submittedSpeed,2);
  assert.equal(other.reverb,undefined);
  assert.equal(timers.size,0);
}
const guard = setTimeout(() => { console.error('FAIL: stalled — slot capacity never recovered (bounded 8000ms)'); process.exit(1); }, 8000);
Promise.resolve().then(main).then(() => { clearTimeout(guard); console.log('PASS: server synthesis slots'); })
  .catch((err) => { clearTimeout(guard); console.error('FAIL:', err); process.exit(1); });
