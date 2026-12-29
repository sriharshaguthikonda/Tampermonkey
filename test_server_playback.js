'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const tick = () => new Promise(resolve => setImmediate(resolve));
const noop = () => {};
function fixture() {
    const r = {};
    const log = [], heard = [], notes = [], cancelled = [], revoked = [];
    const env = {window:{__TTSNS:{helpers:{},TTSReader:r}}, location:{pathname:'/test'},
        console:{...console,warn:(...args)=>log.push(args)}, performance, atob, setTimeout, clearTimeout, URL:{revokeObjectURL:url=>revoked.push(url)}};
    for (const file of ['35-server-tts','70-auto-read','80-flow']) {
        vm.runInNewContext(fs.readFileSync('edge-extension/modules/'+file+'.js','utf8'),env);
    }
    const sentences = ['A.', 'B.', 'C.'].map((text,i)=>({text,startOffset:3*i}));
    const state = {playbackSessionId:1,paragraphIndex:0,sentences};
    const context = {
        currentTime:0, state:'running', close(){this.state='closed';},
        createBufferSource() {
            return {connect:noop,disconnect:noop,stop:noop,
                start(){ if (r.fail==='start') throw Error('private'); heard.push(this.buffer.name); }};
        }
    };
    Object.assign(r,{
        CONFIG:{}, playbackSessionId:1, continuousReadingActive:true, serverPlaybackState:state,
        paragraphsList:[{element:{isConnected:true},text:'A. B. C.'}], currentParagraphIndex:0,
        queuedParagraphs:new Set(), queuedStartOffsets:new Map(), chunkedParagraphState:new Map(),
        interruptedRetryAttempts:new Set(), serverSentenceRequestIds:new Map(),
        serverSentenceAudioCache:new Map(),serverSentenceAudioInflight:new Map(), serverPreparedAudioElements:new Map(),
        speechSynthesis:{}, serverAudioGainNode:{}, serverAudioContext:context,
        advancePlaybackSession(){this.playbackSessionId++;},
        getSelectedServerVoiceId:()=>r.voice||'voice', normalizeServerBaseUrl:()=>'/local',
        isServerVoiceSelected:()=>true, coordinated:()=>false,
        sendRuntimeMessageAsync:async m=>{ if(m.action==='cancelServerTtsRequest') cancelled.push(m.requestId); },
        clearServerWordHighlightTimers:noop, updateDiagnosticsPanel:noop, clearPrewrappedParagraphs:noop,
        flushPendingReverts:noop, revertParagraph:noop, hidePointerArrow:noop, stopAutoScroll:noop,
        updateProgressPanel:noop, releasePlaybackLock:noop, refreshParagraphsIfNeeded:noop,
        showNotification:m=>notes.push(m),logPlaybackGuardEvent:(...args)=>log.push(args),
        scheduleServerWordHighlights:noop, ensureServerAudioGraph:()=>r.fail==='graph'?null:context,
        onServerParagraphComplete(){heard.push('done');},
        async resumeServerAudioPlayback(){
            if(r.fail==='reject') throw Error('private');
            return r.fail!=='resume';
        }
    });
    return {r,state,heard,log,notes,revoked,cancelled};
}
async function cacheRace(reject) {
    const {r,state,revoked,cancelled}=fixture();
    const pending=[];
    r.fetchServerSentenceAudio=()=>new Promise((resolve,reject)=>pending.push({resolve,reject}));
    const first=r.getOrPrepareServerSentenceAudioElement(state,1);
    const key=r.getServerSentenceCacheKey(state,1);
    const oldId=r.serverSentenceRequestIds.get(key);
    r.clearServerSentenceCache();
    const second=r.getOrPrepareServerSentenceAudioElement(state,1);
    const id=r.serverSentenceRequestIds.get(key);
    if(reject) pending[0].reject(Error('private'));
    else pending[0].resolve({wavUrl:'old',audioBuffer:{}});
    await assert.rejects(first);
    assert.deepEqual(cancelled,[oldId]);
    assert.deepEqual(revoked,reject?[]:['old']);
    assert.equal(r.serverSentenceRequestIds.get(key),id);
    assert.equal(r.serverSentenceAudioInflight.size,1);
    assert.equal(r.serverPreparedAudioElements.size,0);
    pending[1].resolve({audioBuffer:{name:'new'}});
    const prepared=await second;
    assert.equal(await r.getOrPrepareServerSentenceAudioElement({...state},1),prepared);
    assert.equal(pending.length,2);
    r.voice='other';
    assert.notEqual(key,r.getServerSentenceCacheKey(state,1));
    r.stopTTS(false);
    await assert.rejects(r.getOrFetchServerSentenceAudio(state,1));
    assert.equal(pending.length,2);
    for(const map of [r.serverSentenceAudioCache,r.serverPreparedAudioElements,
        r.serverSentenceAudioInflight,r.serverSentenceRequestIds]) assert.equal(map.size,0);
}
const ready = name => ({audioBuffer:{duration:1,name},payload:{}});
async function failure(mode) {
    const {r,state,heard,log,notes}=fixture();
    r.fail=mode;
    r.getOrPrepareServerSentenceAudioElement=async (s,i)=>{
        if(i===1 && mode==='fetch') throw Error('private');
        if(i===1 && mode==='missing') return {payload:{}};
        return ready(s.sentences[i].text);
    };
    r.getOrFetchServerSentenceAudio=async()=>({});
    r.scheduleNextSentence=noop;
    let stopped=0;
    r.scheduledNextSource={stop(){stopped++;},disconnect:noop};
    await r.playServerSentence(state,1);
    await tick();
    assert.deepEqual(heard,[],mode+' advanced past B');
    assert.equal(stopped,1);
    assert.equal(r.continuousReadingActive,false);
    assert.equal(notes.length,1);
    assert.doesNotMatch(JSON.stringify(log),/private/);
    r.readFromParagraph=(index,options)=>heard.push([index,options.startCharIndex]);
    r.pauseResumeTTS();
    assert.deepEqual(heard,[[0,3]]);
}
async function retries() {
    const {r,state,notes,heard}=fixture();
    const badges=[];
    r.sendRuntimeMessageAsync=async m=>badges.push(m.degraded);
    r.readFromParagraph=(index,options)=> {
        assert.equal(options.startCharIndex,3);
        state.playbackSessionId=r.playbackSessionId;
        r.serverPlaybackState=state;
        r.serverAudioGainNode={};
        r.serverAudioContext=r.ensureServerAudioGraph();
        r.playServerSentence(state,1);
    };
    r.scheduleNextSentence=noop;
    r.getOrPrepareServerSentenceAudioElement=async()=>{throw Error('private');};
    await r.playServerSentence(state,1);
    r.pauseResumeTTS();
    await tick();
    assert.equal(r.serverRetry.failures,2);
    r.pauseResumeTTS();
    assert.match(notes.at(-1), /Wait/);
    r.serverRetry.retryAt=0;
    r.pauseResumeTTS();
    await tick();
    assert.equal(r.serverRetry.failures,3);
    assert.match(notes.at(-1),/repeatedly/);
    assert.deepEqual(badges,[true]);
    r.serverRetry.retryAt=0;
    r.getOrPrepareServerSentenceAudioElement=async(s,i)=>ready(s.sentences[i].text);
    r.pauseResumeTTS();
    await tick();
    assert.deepEqual(heard,['B.']);
    assert.deepEqual(badges,[true,false]);
    assert.equal(r.serverFailures,0);
    const end=r.serverCurrentSource.onended;
    end(); end();
    await tick();
    assert.deepEqual(heard,['B.','C.']);
    r.stopTTS(false);
    end();
    assert.deepEqual(heard,['B.','C.']);
}
async function ownership() {
    for(const transfer of ['stop','seek','handoff']) {
        const {r,state,heard,notes}=fixture();
        let resume;
        r.getOrPrepareServerSentenceAudioElement=async()=>ready('old');
        r.resumeServerAudioPlayback=()=>new Promise(resolve=>{resume=resolve;});
        const play=r.playServerSentence(state,1);
        await tick();
        if(transfer==='stop') r.stopTTS(false);
        if(transfer==='seek') r.serverPlaybackState={...state};
        if(transfer==='handoff') {r.coordinated=()=>true; r.channel={allowed:()=>false};}
        resume(true);
        await play;
        assert.deepEqual(heard,[]);
        assert.deepEqual(notes,[]);
    }
    const {r,state,heard}=fixture();
    let finish;
    r.getOrPrepareServerSentenceAudioElement=()=>new Promise(resolve=>{finish=resolve;});
    r.serverCurrentSource={};
    const late=r.scheduleNextSentence(state,1,1);
    r.serverCurrentSource={};
    finish(ready('stale'));
    await late;
    assert.deepEqual(heard,[]);
    r.getOrPrepareServerSentenceAudioElement=async(s,i)=>{
        if(i===1) throw Error('prefetch');
        return ready('A.');
    };
    await r.playServerSentence(state,0);
    await tick();
    assert.deepEqual(heard,['A.']);
    assert.equal(r.continuousReadingActive,true);
    assert.equal(r.serverFailures,0);
}
async function nextParagraph() {
    const {r,state}=fixture();
    r.paragraphsList.push({text:'Next.'});
    const sentences=[{text:'Next.',startOffset:0}];
    let calls=0;
    Object.assign(r,{
        isParagraphInCurrentAutoReadLoop:()=>true, shouldUseEmojiVoiceRoutingForParagraph:()=>false,
        buildServerSentencePlan:()=>sentences,
        fetchServerSentenceAudio:async()=>{calls++; return {audioBuffer:{name:'Next.'}};}
    });
    r.CONFIG.VOICE_URI='server:custom/fixture/0';
    r.CONFIG.SERVER_PRECACHE_MODE=false;
    r.serverCurrentSource={};
    await r.scheduleNextSentence(state,1,1);
    r._prefetchNextParagraphSentences(0,1);
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(calls,0,'no configured-server lookahead without precache');
    r.CONFIG.SERVER_PRECACHE_MODE=true;
    r._prefetchNextParagraphSentences(0,1);
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(calls,1);
    const hit=await r.getOrPrepareServerSentenceAudioElement({...state,paragraphIndex:1,sentences},0);
    assert.equal(hit.audioBuffer.name,'Next.');
    assert.equal(calls,1);
    r._prefetchNextParagraphSentences(0,1);
    r.stopTTS(false);
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(calls,1);
}
async function main() {
    for(const mode of ['fetch','missing','graph','reject','resume','start']) await failure(mode);
    await cacheRace(false);
    await cacheRace(true);
    await retries();
    await ownership();
    await nextParagraph();
}
main().then(()=>console.log('PASS server sentence recovery and cache ownership'));

{
    const {r}=fixture();
    const text='🟢 CPU and category done';
    const rules='CPU => central processor\ncentral => wrong\ncategory => x\ncat => bad\nCPU => last';
    const speech=r.prepareSpeech(text,rules);
    assert.equal(speech.text,'🟢 central processor and x done');
    for(const word of ['🟢','and','done']) {
        assert.equal(speech.sourceIndex(speech.text.indexOf(word)),text.indexOf(word));
    }
    assert.equal(speech.sourceIndex(speech.text.indexOf('processor')),3);
    assert.equal(speech.sourceIndex(speech.text.indexOf('x')),text.indexOf('category'));
    assert.equal(speech.sourceIndex(speech.text.length),text.length);
    assert.equal(r.prepareSpeech('ab .+ AB','a => b\nab => q\n.+ => $&').text,'bb $& AB');
    assert.equal(r.prepareSpeech('CPU','bad\n => bad\nCPU => ').text,'CPU');
    assert.equal(r.prepareSpeech('CPU','').sourceIndex,undefined);
    r.CONFIG.TEXT_REPLACEMENTS=rules;
    for (const on of [true,false]) {
        r.CONFIG.SERVER_TEXT_NORMALIZATION_ENABLED=on;
        assert.equal(r.normalizeTextForServerTts(text),speech.text);
    }
}
