'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const media = fs.readFileSync('edge-extension/modules/30-media-boost.js','utf8');
const highlight = fs.readFileSync('edge-extension/modules/60-highlight.js','utf8');
const script = fs.readFileSync('Tampermonkey_scripts/ChatGPT Universal TTS Reader with Precision Navigation & Highlighting.js','utf8');
const start=script.indexOf('        getCssHighlightRegistry() {');
const end=script.indexOf('        isRangeConnected(range) {',start);
assert.ok(start>0 && end>start);
const userHighlight='Object.assign(window.__TTSNS.TTSReader,{'+script.slice(start,end)+'});';

function fixture(code,fail) {
    const warnings=[];
    const r={CONFIG:{VOLUME_BOOST_ENABLED:true,VOLUME_BOOST_LEVEL:1.5},audioContexts:new Map()};
    const window={__TTSNS:{TTSReader:r},CSS:{highlights:{set(){},delete:fail}}};
    vm.runInNewContext(code,{window,console:{warn:(...args)=>warnings.push(args)}});
    return {r,warnings,window};
}
function failure(){throw Error('private');}

async function mediaCase(fail) {
    const {r,warnings}=fixture(media);
    for(let i=0;i<3;i++){
        const el={isConnected:true,volume:0};
        const ctx={state:'suspended',resume:fail,close:fail};
        r.audioContexts.set(el,{ctx,gainNode:{gain:{value:0}}});
        r.boostMediaElement(el);
        assert.equal(el.volume,1);
        el.isConnected=false;
        r.updateVolumeBoostForTrackedMedia();
        assert.equal(r.audioContexts.size,0);
    }
    await new Promise(resolve=>setImmediate(resolve));
    return warnings;
}

(async()=>{
    for (const code of [highlight,userHighlight]) {
        const {r,warnings}=fixture(code,failure);
        for(let i=0;i<10;i++) {
            r.currentWordRange={};
            r.clearCssWordHighlight();
            assert.equal(r.currentWordRange,null);
        }
        assert.deepEqual(warnings,[['[TTSReader] highlight delete failed']]);
        const clean=fixture(code,()=>false);
        clean.r.clearCssWordHighlight();
        assert.deepEqual(clean.warnings,[]);
    }
    for (const fail of [failure,async()=>failure()]) {
        assert.deepEqual(await mediaCase(fail),[
            ['[TTSReader] media resume failed'],['[TTSReader] media close failed']
        ]);
    }
    assert.deepEqual(await mediaCase(async()=>{}),[]);
    const {r,warnings,window}=fixture(media);
    window.AudioContext=class {constructor(){failure();}};
    r.boostMediaElement({});
    r.boostMediaElement({});
    assert.deepEqual(warnings,[['[TTSReader] media boost failed']]);
    console.log('PASS media and highlight cleanup warnings are bounded and redact errors');
})();
