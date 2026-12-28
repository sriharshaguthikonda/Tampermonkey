'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Chromium ends an utterance normally, without a start, in a muted tab.
// The reader must stop on it instead of counting the sentence as spoken.
const reader = {};
vm.runInNewContext(fs.readFileSync('edge-extension/modules/70-auto-read.js','utf8'),{
    window:{__TTSNS:{TTSReader:reader,helpers:{}}}
});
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
// A browser can supply neither callback. Until a real event arrives the
// utterance stays pending, and no timeout can certify its completion.
assert.equal(muted.__tmxStarted,false);
assert.equal(reader.continuousReadingActive,true);
assert.equal(events.includes('advance'),false);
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

// In shared mode the channel receives the unheard sentence as the place to resume.
events.length = 0;
reader.continuousReadingActive = true;
reader.coordinated = () => true;
const halts = [];
reader.channel = {allowed(){return true;},halt(natural,position){halts.push({natural,position:{...position}});}};
reader.queuedStartOffsets.set(0,3);
reader.enqueueParagraph(0);
const shared = queued[queued.length-1];
assert.equal(shared.__tmxStartOffset,3);
shared.onend();
assert.deepEqual(halts,[{natural:false, position:{paragraphIndex:0, startCharIndex:3}}]);
assert.equal(events.some(e=>e.startsWith('stop:')),false);
assert.equal(events.filter(e=>e.startsWith('note:')).length,1);
assert.equal(events.includes('advance'),false);
reader.continuousReadingActive = false;
reader.onUtteranceEndedUnstarted(2,{__tmxStartOffset:5});
assert.equal(halts.length,1); // an inactive reader saves nothing
assert.equal(events.filter(e=>e.startsWith('note:')).length,1);
reader.coordinated = () => false;
delete reader.channel;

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
console.log('PASS an utterance that ends without starting stops reading on both platforms and a started one still advances, including shared mode');

// Spoken indices map to the source for both highlighting and coordinated resume.
reader.CONFIG.TEXT_REPLACEMENTS='CPU => central processor';
reader.CONFIG.WORD_HIGHLIGHT_ENABLED=true;
reader.continuousReadingActive=true;
reader.queuedParagraphs.clear();
reader.paragraphsList=[{text:'Old. CPU done.',element:{}}];
reader.queuedStartOffsets.set(0,5);
reader.coordinated=()=>true;
reader.channel={allowed:()=>true};
const marks=[];
reader.highlightCurrentWord=event=>marks.push(event.charIndex);
reader.enqueueParagraph(0);
const changed=queued.at(-1);
assert.equal(changed.text,'central processor done.');
for (const index of [0,8,18]) changed.onboundary({name:'word',charIndex:index});
assert.deepEqual(marks,[0,0,4]);
assert.equal(reader.channel.wordOffset,9);
assert.equal(reader.paragraphsList[0].text,'Old. CPU done.');
