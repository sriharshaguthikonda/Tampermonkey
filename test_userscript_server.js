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
assert.match(source,/@version      3\.34/);
const step = () => new Promise(resolve => setImmediate(resolve));
const noop = () => {};
function fixture() {
    const log = [], notes = [], calls = [], pending = [];
    let mode, responseBlob;
    const revoked=[];
    class TestURL extends URL {}
    TestURL.createObjectURL = () => "blob:fixture";
    TestURL.revokeObjectURL = url => revoked.push(url);
    const audio = [];
    class Audio {
        constructor(url) {this.url=url; this.duration=10; this.currentTime=0; this.preservesPitch=false; audio.push(this);}
        async play() {
            if(mode==='reject') throw Error('failed play');
            if(mode==='error') {this.onerror(); throw Error('late rejection');}
            this.onplay();
            log.push(this.url);
        }
        pause() { this.paused=true; }
    }
    const fetch = async (url,opts) => {
        const {signal}=opts;
        const text=opts.body ? JSON.parse(opts.body).input : url.searchParams.get('text');
        calls.push({text,signal,url:String(url),opts});
        if(mode==='delay') await new Promise(resolve=>pending.push(resolve));
        if (!opts.body) return {ok:mode!=='http', json:async()=>({audioUrl:text})};
        const response = new Response(responseBlob || new Blob(['RIFF0000WAVE'],{type:'audio/wav'}));
        if (mode==='oversized') response.headers.set('content-length', String(11*1024*1024));
        return response;
    };
    const r=vm.runInNewContext('({'+source.slice(rateStart,rateEnd)+source.slice(start,end)+'})',{
        URL:TestURL, Blob, AbortController, fetch, Audio, location:{pathname:'/fixture'}, setTimeout, clearTimeout
    });
    Object.assign(r,{
        CONFIG:{SERVER_VOICE_URL:'https://example.invalid/',REVERB_VOICE_URL:'http://127.0.0.1:17864/v1/audio/speech',REVERB_MODEL:'reverb',SERVER_VOICE_MAX_CACHE_SIZE:10,SPEECH_RATE:1},
        serverVoiceEnabled:true,serverEpoch:0,serverPending:new Map(),serverSentenceCache:new Map(),serverObjectUrls:new Set(),
        currentParagraphIndex:0,continuousReadingActive:true,
        paragraphsList:[{text:'A. B. C',element:{isConnected:true}}],
        clearReplyStream:noop, speechSynthesis:{}, queuedParagraphs:new Set(),clearPrewrappedParagraphs:noop,
        flushPendingReverts:noop,revertParagraph:noop,hidePointerArrow:noop,stopAutoScroll:noop,
        updateProgressPanel:noop,showNotification:m=>notes.push(m)
    });
    return {r,audio,log,calls,notes,pending,revoked,set:value=>{mode=value;},blob:value=>{responseBlob=value;}};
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
async function reverbBehavior() {
    const f=fixture(), {r,calls,audio,revoked}=f;
    r.currentVoice={name:'en_female_narrator',voiceURI:'reverb:en_female_narrator'};
    r.CONFIG.SPEECH_RATE=3;
    const url=await r.fetchServerAudio('hello',0);
    assert.equal(url,'blob:fixture');
    assert.equal(calls[0].url,'http://127.0.0.1:17864/v1/audio/speech');
    assert.equal(calls[0].opts.method,'POST');
    assert.equal(calls[0].opts.redirect,'error');
    assert.equal(calls[0].opts.credentials,'omit');
    assert.equal(calls[0].opts.referrerPolicy,'no-referrer');
    assert.deepEqual(JSON.parse(calls[0].opts.body),{model:'reverb',input:'hello',voice:'en_female_narrator',response_format:'wav',speed:1});
    r.paragraphsList[0].text='Same. Same.';
    const offsets=[];
    r.highlightWordByCharIndex=offset=>offsets.push(offset);
    assert.equal(r.getServerSentences('First word. Same.',6)[0].text,'word.');
    r.continueServerPlayback(0,1);
    await step();
    assert.equal(audio[0].playbackRate,2.25);
    assert.equal(audio[0].preservesPitch,true);
    assert.equal(offsets[0],6);
    r.clearServerPlayback();
    assert.ok(revoked.includes('blob:fixture'));
    f.blob(new Blob(['invalid'],{type:'audio/wav'}));
    await assert.rejects(r.fetchServerAudio('bad',1),/Invalid Reverb WAV/);
    f.set('oversized');
    await assert.rejects(r.fetchServerAudio('large',2),/too large/);
    f.set('chunked');
    f.blob(new Blob([new Uint8Array(10*1024*1024+1)],{type:'audio/wav'}));
    await assert.rejects(r.fetchServerAudio('chunked',2),/too large/);
    f.blob(null);
    f.set('delay');
    const late=r.fetchServerAudio('late',3);
    r.clearServerPlayback();
    f.pending.shift()();
    await assert.rejects(late);
    assert.equal(r.serverSentenceCache.size,0);
}
(async()=>{
    for(const mode of ['http','reject','error']) await recovery(mode);
    await cache();
    await reverbBehavior();
    const {r,calls}=fixture();
    r.CONFIG.VOICE_PREFERENCES={textReplacements:'CPU => processor'};
    await r.fetchServerAudio('CPU',0);
    r.CONFIG.VOICE_PREFERENCES.textReplacements='';
    await r.fetchServerAudio('CPU',0);
    assert.deepEqual(calls.map(c=>c.text),['processor','CPU']);
    console.log('PASS userscript server stops, retries, pause, stale callbacks and cache identity');
})();
