'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const reader = {};
const location = {pathname:'/c/a'};
// The host Date goes in so the settle window can be moved forward.
const context = {window:{__TTSNS:{TTSReader:reader}},location,clearTimeout,setTimeout,Date};
const moduleSource = fs.readFileSync('edge-extension/modules/69-stream.js','utf8');
vm.runInNewContext(moduleSource,context);
const script = fs.readFileSync('Tampermonkey_scripts/ChatGPT Universal TTS Reader with Precision Navigation & Highlighting.js','utf8');
function cursorSource(source) {
    return source.slice(source.indexOf('        nextStreamSlice('),source.indexOf('        isReplyStreaming()'));
}
assert.equal(cursorSource(script).replace(/\r/g,''),cursorSource(moduleSource).replace(/\r/g,''));
// The rest of the stream logic matches too, apart from the extension's shared-queue blocks.
function methodSource(source, name) {
    const lines = source.replace(/\r/g,'').split('\n');
    const at = lines.findIndex(line => line.startsWith(`        ${name}(`));
    if (at < 0) return null;
    return lines.slice(at,lines.indexOf('        },',at+1)+1).join('\n');
}
function withoutCoordination(text) {
    const lines = text.split('\n');
    const kept = [];
    for (let i = 0; i < lines.length; i++) {
        if (/^\s*if \(this\.coordinated\?\.\(\)\) \{\s*$/.test(lines[i])) {
            let depth = 1;
            while (depth > 0 && i+1 < lines.length) {
                i++;
                for (const ch of lines[i]) { if (ch === '{') depth++; else if (ch === '}') depth--; }
            }
            continue;
        }
        kept.push(lines[i]);
    }
    return kept.join('\n');
}
for (const name of ['streamSourceText','nextStreamSlice','streamStart','beginReplyStream','clearReplyStream','advanceReplyStream']) {
    const a = methodSource(script,name), b = methodSource(moduleSource,name);
    assert.ok(a && b,`${name} exists on both platforms`);
    assert.equal(withoutCoordination(a),withoutCoordination(b),`${name} parity`);
}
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

// Gap trim drops the paragraph's final terminators from the spoken text.
// Sentence ends are still found on the cleaned text; offsets live in that space.
const trimGap = cleaned => cleaned.replace(/\s+$/,'').replace(/[.!?]+$/,'').replace(/\s+$/,'');
const gapSlice = (cleaned,start=0,final=false) => reader.nextStreamSlice([{text:trimGap(cleaned),cleanedText:cleaned}],{index:0,start},final);
assert.deepEqual({...gapSlice('Follow three.')},{index:0,start:0,end:13,text:'Follow three'});
assert.deepEqual({...gapSlice('Follow three. Next.',13)},{index:0,start:14,end:19,text:'Next'});
assert.deepEqual({...gapSlice('Follow three. Next. And a fra',19,true)},{index:0,start:20,end:29,text:'And a fra'});
assert.equal(gapSlice('Follow three. ',13),null);
assert.deepEqual({...gapSlice('Wait... what happened?',5)},{index:0,start:8,end:22,text:'what happened'});
assert.deepEqual({...gapSlice('He said stop." Then he left.',13)},{index:0,start:15,end:28,text:'Then he left'});
assert.deepEqual({...gapSlice('Follow three.) Next.',13)},{index:0,start:15,end:20,text:'Next'});
assert.equal(gapSlice('The value is 3.'),null); // a period after a digit may still grow
assert.deepEqual({...gapSlice('The value is 3.',0,true)},{index:0,start:0,end:15,text:'The value is 3'});
assert.deepEqual({...gapSlice('The value is 3.14 exactly.')},{index:0,start:0,end:26,text:'The value is 3.14 exactly'});
assert.equal(gapSlice('The U.S.'),null); // one capital before a trailing period may be an initial
assert.deepEqual({...gapSlice('A. B.')},{index:0,start:0,end:2,text:'A.'});
assert.equal(gapSlice('A. B.',2),null);
assert.deepEqual({...gapSlice('Dr. Smith arrived.')},{index:0,start:0,end:18,text:'Dr. Smith arrived'});
assert.deepEqual({...gapSlice('你好。后')},{index:0,start:0,end:3,text:'你好。'});
assert.equal(gapSlice('...'),null); // nothing speakable is left after the trim
assert.equal(gapSlice('Wait. —',5,true),null); // punctuation alone is never spoken
assert.equal(slice('Hello world. —',12,true),null);
// Without cleaned text, or when it is not a superstring, the spoken text is scanned alone.
assert.deepEqual({...reader.nextStreamSlice([{text:'Follow three.'}],{index:0,start:0},false)},
    {index:0,start:0,end:13,text:'Follow three.'});
assert.deepEqual({...reader.nextStreamSlice([{text:'Next.',cleanedText:'Different.'}],{index:0,start:0},false)},
    {index:0,start:0,end:5,text:'Next.'});
assert.equal(reader.nextStreamSlice([{text:'Follow three',cleanedText:'Different.'}],{index:0,start:0},false),null);
assert.deepEqual({...gapSlice('Wait. "Hello there."',5)},{index:0,start:7,end:20,text:'Hello there."'}); // an opening quote is skipped like other punctuation
assert.equal(gapSlice('Hi.',2),null); // only the terminator lies past the trimmed text
assert.deepEqual({...gapSlice('Follow one. Follow three. Next.',25)},{index:0,start:26,end:31,text:'Next'}); // an offset saved at the end of the trimmed text still finds the next sentence
assert.deepEqual({...gapSlice('Wait. ... what happened?',5)},{index:0,start:10,end:24,text:'what happened'});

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

// A lone finished sentence is spoken while the reply is still generating, and
// only new text is spoken after it grows, through a rewrite and a settle.
const gapNode = {isConnected:true,textContent:'Follow three.',querySelector:()=>null};
const gapSpoken = [];
const gapParagraphs = () => [{text:trimGap(gapNode.textContent),cleanedText:gapNode.textContent}];
const realNow = Date.now;
const settle = ms => { Date.now = ()=>realNow()+ms; reader.advanceReplyStream(); Date.now = realNow; };
Object.assign(reader,{
    refreshParagraphsIfNeeded(){this.paragraphsList=gapParagraphs();},
    readFromParagraph(){gapSpoken.push(this.replyStream.piece.text);}
});
location.pathname='/c/a';
reader.continuousReadingActive=true;
reader.beginReplyStream(gapNode,{paragraphIndex:0,startCharIndex:0});
assert.deepEqual(gapSpoken,['Follow three']);
assert.deepEqual({...reader.replyStream.cursor},{index:0,start:0});
reader.finishReplySlice();
assert.deepEqual({...reader.replyStream.cursor},{index:0,start:13}); // a cleaned-text offset
gapNode.textContent = 'Follow three. Next.';
reader.advanceReplyStream();
assert.deepEqual(gapSpoken,['Follow three','Next']);
reader.finishReplySlice();
gapNode.textContent = 'Follow three. Next. And a fra';
reader.advanceReplyStream();
assert.deepEqual(gapSpoken,['Follow three','Next']); // an unfinished fragment waits
reader.isReplyStreaming = ()=>false;
settle(1000);
assert.deepEqual(gapSpoken,['Follow three','Next','And a fra']);
reader.finishReplySlice();
settle(1000);
assert.equal(reader.replyStream,null); // the settled reply is complete

gapNode.textContent = 'Follow three.';
reader.continuousReadingActive=true;
reader.beginReplyStream(gapNode,{paragraphIndex:0,startCharIndex:0});
reader.finishReplySlice();
gapNode.textContent = 'Follow two. Next.'; // the spoken sentence was rewritten
reader.advanceReplyStream();
assert.equal(reader.replyStream,null);
assert.deepEqual(gapSpoken,['Follow three','Next','And a fra','Follow three']);

gapNode.textContent = 'Follow three.';
reader.isReplyStreaming = ()=>true;
reader.continuousReadingActive = true;
reader.beginReplyStream(gapNode,{paragraphIndex:0,startCharIndex:0});
reader.finishReplySlice();
gapNode.textContent = 'Follow threeNext. More.'; // the consumed period was removed
reader.advanceReplyStream();
assert.equal(reader.replyStream,null); // the saved offset would drop a letter
assert.deepEqual(gapSpoken,['Follow three','Next','And a fra','Follow three','Follow three']);

// The paragraph that holds the cursor can vanish from a redraw.
let gone = false;
Object.assign(reader,{refreshParagraphsIfNeeded(){this.paragraphsList = gone ? [] : gapParagraphs();}});
gapNode.textContent = 'Follow three.';
reader.isReplyStreaming = ()=>true;
reader.continuousReadingActive = true;
reader.beginReplyStream(gapNode,{paragraphIndex:0,startCharIndex:0});
reader.finishReplySlice();
gapNode.textContent = 'Follow three. Next.';
gone = true;
reader.advanceReplyStream();
assert.equal(reader.replyStream,null); // the paragraph is gone, so the stream stops
assert.deepEqual(gapSpoken,['Follow three','Next','And a fra','Follow three','Follow three','Follow three']);
console.log('PASS streaming cursor, gap-trimmed sentence ends, userscript parity, stale callbacks, rewrite and navigation, a vanished paragraph');

// Exercise both real queue builders. A stream must never enqueue the next
// (possibly unfinished) paragraph. When the stream ends, restore lookahead.
for (const edge of [true, false]) {
    const source = edge ? fs.readFileSync('edge-extension/modules/75-queue.js','utf8') : script;
    const lookahead = edge ? methodSource(fs.readFileSync('edge-extension/modules/35-server-tts.js','utf8'), 'getEffectiveQueueLookahead') : '';
    const queue = vm.runInNewContext('({' + lookahead + methodSource(source, 'queueFromIndex') + '})', {clearTimeout});
    const starts = [];
    Object.assign(queue, {
        queuedParagraphs:new Set(), queuedStartOffsets:new Map(), chunkedParagraphState:new Map(),
        CONFIG:{QUEUE_LOOKAHEAD:2}, paragraphsList:[{}, {}, {}, {}],
        advancePlaybackSession(){}, cancelActiveSpeechQueue(){}, logPlaybackGuardEvent(){},
        enqueueParagraph(index){ starts.push(index); }
    });
    queue.replyStream = {};
    queue.queueFromIndex(1);
    assert.deepEqual(starts.splice(0), [1]);
    queue.replyStream = null;
    if (edge) {
        queue.coordinated = () => true;
        queue.queueFromIndex(1);
        assert.deepEqual(starts.splice(0), [1]);
        queue.coordinated = () => false;
    }
    queue.queueFromIndex(1);
    assert.deepEqual(starts, [1,2,3]);
}
