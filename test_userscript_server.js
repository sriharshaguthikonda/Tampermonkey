'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = fs.readFileSync('Tampermonkey_scripts/ChatGPT Universal TTS Reader with Precision Navigation & Highlighting.js','utf8');
const start = source.indexOf('        prepareSpeech(text, rawRules) {');
const end = source.indexOf('        isPlaybackSessionActive()', start);
const rateStart = source.indexOf('        showPlaybackRate(');
const rateEnd = source.indexOf('        isFastVoiceEligible(', rateStart);
assert.ok(rateStart > 0 && rateEnd > rateStart);
assert.ok(start > 0 && end > start);
assert.match(source,/serverVoiceEnabled: false/);
const step = () => new Promise(resolve => setImmediate(resolve));
const noop = () => {};
function fixture() {
    const log = [], notes = [], calls = [], pending = [];
    let mode;
    const audio = [];
    class Audio {
        constructor(url) {this.url=url; audio.push(this);}
        async play() {
            if(mode==='reject') throw Error('failed play');
            if(mode==='error') {this.onerror(); throw Error('late rejection');}
            this.onplay();
            log.push(this.url);
        }
        pause() { this.paused=true; }
    }
    const fetch = async (url,{signal}) => {
        const text=url.searchParams.get('text');
        calls.push({text,signal});
        if(mode==='delay') await new Promise(resolve=>pending.push(resolve));
        return {ok:mode!=='http',json:async()=>({audioUrl:text})};
    };
    const r=vm.runInNewContext('({'+source.slice(rateStart,rateEnd)+source.slice(start,end)+'})',{
        URL, AbortController, fetch, Audio, location:{pathname:'/fixture'}, setTimeout, clearTimeout
    });
    Object.assign(r,{
        CONFIG:{SERVER_VOICE_URL:'https://example.invalid/',SERVER_VOICE_MAX_CACHE_SIZE:10,SPEECH_RATE:1},
        serverVoiceEnabled:true,serverEpoch:0,serverPending:new Map(),serverSentenceCache:new Map(),
        currentParagraphIndex:0,continuousReadingActive:true,
        paragraphsList:[{text:'A. B. C',element:{isConnected:true}}],
        clearReplyStream:noop, speechSynthesis:{}, queuedParagraphs:new Set(),clearPrewrappedParagraphs:noop,
        flushPendingReverts:noop,revertParagraph:noop,hidePointerArrow:noop,stopAutoScroll:noop,
        updateProgressPanel:noop,showNotification:m=>notes.push(m)
    });
    return {r,audio,log,calls,notes,pending,set:value=>{mode=value;}};
}
async function recovery(mode) {
    const {r,audio,log,notes,set}=fixture();
    r.continueServerPlayback(0,0);
    await step();
    assert.match(r.lastRateLabel, /Server.*1× requested.*rate unknown/);
    assert.doesNotMatch(r.lastRateLabel, /2×|applied/);
    const oldEnd=audio[0].onended;
    set(mode);
    oldEnd();
    await step();
    oldEnd();
    assert.deepEqual(log,['A.']);
    assert.equal(notes.length,1);
    assert.match(notes[0],/retry/);
    set(null);
    r.pauseResumeTTS();
    await step();
    assert.deepEqual(log,['A.','B.']);
    audio.at(-1).onended();
    await step();
    assert.deepEqual(log,['A.','B.','C']);
    r.pauseResumeTTS();
    assert.equal(r.isPaused,true);
    assert.ok(audio.at(-1).paused);
    const late=audio.at(-1).onended;
    r.stopTTS(false);
    late();
    assert.equal(notes.length,1);
}
async function cache() {
    const {r,calls,pending,set,log}=fixture();
    r.CONFIG.SERVER_VOICE_URL='https://api.example.com/tts';
    await assert.rejects(r.fetchServerAudio('private',0));
    assert.equal(calls.length,0);
    r.CONFIG.SERVER_VOICE_URL='https://example.invalid/';
    const prefix='a'.repeat(60);
    for(const suffix of ['x','y','y']) await r.fetchServerAudio(prefix+suffix,0);
    r.currentVoice={voiceURI:'other'};
    await r.fetchServerAudio(prefix+'y',0);
    r.CONFIG.SPEECH_RATE=2;
    await r.fetchServerAudio(prefix+'y',0);
    assert.equal(calls.length,4);
    set('delay');
    const first=r.playServerSentence('late',0);
    r.stopTTS(false);
    assert.ok(calls.at(-1).signal.aborted);
    r.continuousReadingActive=true;
    const second=r.playServerSentence('late',0);
    pending.shift()();
    await first;
    assert.deepEqual(log,[]);
    assert.equal(r.serverPending.size,1);
    assert.equal(r.serverSentenceCache.size,0);
    pending.shift()();
    await second;
    assert.deepEqual(log,['late']);
}
(async()=>{
    for(const mode of ['http','reject','error']) await recovery(mode);
    await cache();
    const {r,calls}=fixture();
    r.CONFIG.VOICE_PREFERENCES={textReplacements:'CPU => processor'};
    await r.fetchServerAudio('CPU',0);
    r.CONFIG.VOICE_PREFERENCES.textReplacements='';
    await r.fetchServerAudio('CPU',0);
    assert.deepEqual(calls.map(c=>c.text),['processor','CPU']);
    console.log('PASS userscript server stops, retries, pause, stale callbacks and cache identity');
})();
