'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function reader() {
    const r = {CONFIG:{SPEECH_RATE:2.5, UNSTABLE_VOICE_RATE_CAP:1.6, VOICE_URI:'selected'},
        logPlaybackGuardEvent() {}};
    vm.runInNewContext(fs.readFileSync('edge-extension/modules/40-voice.js','utf8'),
        {window:{__TTSNS:{TTSReader:r}}});
    return r;
}

const r = reader();
const david = {name:'Microsoft David - English (United States)',localService:true,voiceURI:'selected'};
const james = {...david,name:'Microsoft James - English (Australia)'};
assert.equal(r.getSafeSpeechRate(david),2.5);
assert.equal(r.getSafeSpeechRate(james),2.5);
r.CONFIG.SPEECH_RATE = 5;
assert.equal(r.getSafeSpeechRate(david),3);
assert.equal(r.getSafeSpeechRate({...david,voiceURI:'other'}),1.6);
assert.equal(r.getSafeSpeechRate({...david,localService:false}),1.6);
assert.equal(r.getSafeSpeechRate({...david,name:'Microsoft Jameson'}),1.6);
assert.equal(r.getSafeSpeechRate({...david,name:'Microsoft Zira'}),1.6);
assert.equal(r.getSafeSpeechRate({...david,name:'Google US English'}),5);
assert.equal(r.isFastVoiceEligible({...david,name:'Microsoft James Natural'}),false);
r.CONFIG.VOICE_URI = '';
assert.equal(r.getSafeSpeechRate(david),1.6);
r.CONFIG.VOICE_URI = 'selected';
for (const error of ['canceled','interrupted','aborted']) {
    r.noteFastVoiceFailure({voice:david,rate:3},{error});
}
r.noteFastVoiceFailure({voice:david,rate:1.6},{error:'synthesis-failed'});
assert.equal(r.getSafeSpeechRate(david),3);
r.noteFastVoiceFailure({voice:david,rate:3},{error:'synthesis-failed'});
assert.equal(r.getSafeSpeechRate(david),1.6);
assert.equal(reader().getSafeSpeechRate(david),2.5);
console.log('PASS explicit local 3x limit, cancellation, fault fallback and tab isolation');
