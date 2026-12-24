'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const reader = {};
const location = {pathname:'/c/a'};
const context = {window:{__TTSNS:{TTSReader:reader}},location,clearTimeout,setTimeout};
const moduleSource = fs.readFileSync('edge-extension/modules/69-stream.js','utf8');
vm.runInNewContext(moduleSource,context);
const script = fs.readFileSync('Tampermonkey_scripts/ChatGPT Universal TTS Reader with Precision Navigation & Highlighting.js','utf8');
function cursorSource(source) {
    return source.slice(source.indexOf('        nextStreamSlice('),source.indexOf('        isReplyStreaming()'));
}
assert.equal(cursorSource(script).replace(/\r/g,''),cursorSource(moduleSource).replace(/\r/g,''));
const slice = (text,start=0,final=false) => reader.nextStreamSlice([{text}],{index:0,start},final);
const growing = 'Hello world. More text here. Next bit';
assert.deepEqual({...slice(growing)},{index:0,start:0,end:12,text:'Hello world.'});
assert.equal(slice('Hello world. More',12),null);
assert.deepEqual({...slice(growing,12)},{index:0,start:13,end:28,text:'More text here.'});
assert.equal(slice(growing,28),null);
const tail = slice(growing,28,true);
assert.equal(tail.text,'Next bit');
assert.equal(slice(growing,tail.end,true),null);
assert.equal(slice('Pi is 3.14 exactly. Done.').text,'Pi is 3.14 exactly.');
assert.equal(slice('Dr. Smith said “hello.” Then').text,'Dr. Smith said “hello.”');
assert.equal(slice('你好。后').text,'你好。');
assert.equal(slice('  '),null);
const cursor = {index:0,start:4};
const paras = [{text:'One.'},{text:' '},{text:'Two. More'}];
assert.deepEqual({...reader.nextStreamSlice(paras,cursor,false)},{index:2,start:0,end:4,text:'Two.'});
assert.deepEqual(cursor,{index:0,start:4}); // move only on completion

const node = {isConnected:true,textContent:'First. Grow',querySelector:()=>null};
const spoken = [];
Object.assign(reader,{
    CONFIG:{AUTO_READ_NEW_MESSAGES:true},continuousReadingActive:true,
    getAssistantParagraphs(){return this.paragraphsList;},
    refreshParagraphsIfNeeded(){this.paragraphsList=[{text:node.textContent}];},
    isAutoReadEligibleMessage:()=>true,isReplyStreaming:()=>true,
    readFromParagraph(){spoken.push(this.replyStream.piece.text);},
    stopTTS(){this.clearReplyStream();this.continuousReadingActive=false;}
});
reader.refreshParagraphsIfNeeded();
reader.beginReplyStream(node,{paragraphIndex:0,startCharIndex:0});
reader.finishReplySlice();
reader.finishReplySlice(); // late end while awaiting more text
assert.deepEqual(spoken,['First.']);
node.textContent = 'Changed. More text.';
reader.advanceReplyStream();
assert.equal(reader.replyStream,null);
reader.continuousReadingActive=true;
reader.beginReplyStream(node,{paragraphIndex:0,startCharIndex:0});
location.pathname='/c/b';
reader.finishReplySlice();
assert.equal(reader.replyStream,null);
assert.deepEqual(spoken,['First.','Changed.']);
console.log('PASS streaming cursor, userscript parity, stale callbacks, rewrite and navigation');
