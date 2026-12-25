'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Chromium ends an utterance normally, without a start, in a muted tab.
// The reader must stop on it instead of counting the sentence as spoken.
const reader = {};
vm.runInNewContext(fs.readFileSync('edge-extension/modules/75-queue.js','utf8'),{
    window:{__TTSNS:{TTSReader:reader}},console,performance,setTimeout,clearTimeout,
    SpeechSynthesisUtterance:class { constructor(text) { this.text = text; } }
});
const events = [];
const queued = [];
Object.assign(reader,{
    CONFIG:{WORD_HIGHLIGHT_ENABLED:false},continuousReadingActive:true,playbackSessionId:1,
    speechSynthesis:{speak(u){queued.push(u);}},paragraphsDirty:false,
    paragraphsList:[{text:'One. Two.',element:{}}],
    queuedParagraphs:new Set(),queuedStartOffsets:new Map(),chunkedParagraphState:new Set(),
    isParagraphInCurrentAutoReadLoop:()=>true,isStaleUtterance:()=>false,getMaxSynthBacklog:()=>2,
    getQueuedSpeechForIndex:(index,para,offset)=>({utteranceText:para.text.slice(offset),startOffset:offset,speakerEmoji:''}),
    shouldUseEmojiVoiceRoutingForParagraph:()=>false,resolvePreferredVoice:()=>null,
    getSafeSpeechRate:()=>1,getSpeechVolume:()=>1,
    shouldHighlightWordsForElement:()=>false,prepareParagraphForReading:()=>'',
    interruptedRetryAttempts:new Set(),startAutoScroll(){},maybeAutoScrollOnStart(){},
    updateDiagnosticsPanel(){},updateProgressPanel(){},
    clearHighlights(){},deferProcessedParagraphRevert(){},flushPendingReverts(){},revertParagraph(){},
    finishReplySlice(){events.push('advance');return true;},
    logPlaybackGuardEvent(event){events.push(event);},
    stopTTS(notify){events.push('stop:'+notify);this.continuousReadingActive=false;},
    showNotification(message){events.push('note:'+message);},
    coordinated(){return false;}
});
reader.enqueueParagraph(0);
assert.equal(queued.length,1);
const muted = queued[0];
muted.onend(); // no start, as a muted tab reports it
assert.equal(events.includes('advance'),false,'an unheard sentence is not advanced past');
assert.ok(events.includes('utterance-ended-unstarted'));
assert.ok(events.some(e=>e.startsWith('stop:false')));
assert.equal(events.filter(e=>e.startsWith('note:')).length,1);
assert.match(events.find(e=>e.startsWith('note:')),/muted/);
assert.equal(reader.continuousReadingActive,false);
muted.onend(); // a repeated callback changes nothing
assert.equal(events.filter(e=>e.startsWith('note:')).length,1);
reader.continuousReadingActive = true;
reader.onUtteranceEnd(1); // callers without an utterance keep the old behaviour
assert.equal(events.includes('advance'),true);

// The same utterance that did start still advances exactly once.
events.length = 0;
Object.assign(reader,{continuousReadingActive:true});
reader.enqueueParagraph(0);
const heard = queued[queued.length-1];
heard.onstart();
assert.equal(heard.__tmxStarted,true);
heard.onend();
assert.equal(events.filter(e=>e==='advance').length,1);
assert.equal(events.includes('utterance-ended-unstarted'),false);

// Userscript parity: its wiring refuses to advance and stops with the same notice.
const script = fs.readFileSync('Tampermonkey_scripts/ChatGPT Universal TTS Reader with Precision Navigation & Highlighting.js','utf8');
const from = script.indexOf('        onUtteranceEndedUnstarted(index) {');
assert.ok(from > 0,'userscript has the unstarted handler');
const to = script.indexOf('        onUtteranceEnd(index) {',from);
const handler = vm.runInNewContext('({' + script.slice(from,to).trim().replace(/,$/,'') + '})',{}).onUtteranceEndedUnstarted;
const seen = [];
handler.call({continuousReadingActive:true,stopTTS(notify){seen.push('stop:'+notify);},showNotification(m){seen.push('note:'+m);}},0);
assert.deepEqual(seen,['stop:false','note:Speech did not start. If this tab is muted, unmute it and play again.']);
assert.ok(script.includes('if (utterance.__tmxStarted === false) return this.onUtteranceEndedUnstarted(index);'));
console.log('PASS an utterance that ends without starting stops reading on both platforms and a started one still advances');
