const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const {webcrypto} = require('node:crypto');
const {setTimeout: delay} = require('node:timers/promises');

function setup() {
    let receive, disconnect;
    const sent = [];
    const port = {postMessage:m=>sent.push(m),
        onMessage:{addListener:fn=>{receive=fn;}},
        onDisconnect:{addListener:fn=>{disconnect=fn;}}};
    const node = {textContent:'An old answer.',isConnected:true,querySelector:()=>null,getAttribute:()=>null};
    const reader = {
        CONFIG:{AUTO_READ_NEW_MESSAGES:true, AUTO_READ_STABLE_MS:20}, speechSynthesis:{},
        isChatGPTPage:true, paragraphsList:[], exchangeKey:()=> 'turn-1',exchangeForElement:()=>({}),
        resolveSingleton:()=>null, exchanges:()=>[], showNotification(){}, isPlaybackSessionActive(){return false;},
        stopTTS(){this.channel.release({paragraphIndex:2,startCharIndex:4});}
    };
    const context=vm.createContext({
        window:{__TTSNS:{TTSReader:reader,helpers:{}}},
        chrome:{runtime:{connect:()=>port}}, crypto:webcrypto,TextEncoder,
        document:{addEventListener(){},title:'Example'},location:{origin:'https://chatgpt.com',pathname:'/c/example'},
        setTimeout,clearTimeout,setInterval,clearInterval,console
    });
    for (const file of ['15-playback-lock','16-coordination','35-server-tts','70-auto-read']) {
        vm.runInContext(fs.readFileSync(__dirname+'/edge-extension/modules/'+file+'.js','utf8'),context);
    }
    reader.getLatestAssistantMessageElement=()=>node;
    reader.getAuditState=()=> 'idle';
    reader.getSpeechChunkMaxChars=()=>180;
    reader.initCoordinator();
    return {reader,node,sent,receive,disconnect,context};
}
(async()=>{
    // On reload the sync handshake can precede the first state with an
    // offline item. A fully hydrated page need not produce any more mutations.
    {
        const {reader,node,sent,receive} = setup();
        reader.exchanges = () => [{}];
        reader.resolveInExchange = () => node;
        reader.channel.key = async () => 'waiting';
        receive({op:'sync'});
        const state = {op:'state',health:'online',profile:'profileA1',
            state:{items:[{id:'waiting',profile:'profileA1',online:false}]}};
        receive(state);
        receive(state);
        await delay(50);
        assert.equal(sent.filter(m => m.op === 'bind').length, 1, 'restore a static page on first missing state');
        assert.equal(sent.filter(m => m.op === 'ready').length, 0);
    }
    const moduleText=fs.readFileSync(__dirname+'/edge-extension/speech-events.js','utf8');
    const events=await import('data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64'));
    const secret={profile:'private-profile',token:'private-grant',tab:12345678,kind:'private',
        url:'https://example.test/private',title:'private',text:'private'};
    assert.equal(events.recordSpeechEvent('private',secret,secret,'private'),null);
    for (let i=0;i<140;i++) events.recordSpeechEvent('grant',secret,secret,'private');
    const rows=events.speechEvents();
    assert.equal(rows.length,100);
    assert.doesNotMatch(JSON.stringify(rows),/private|https|12345678/);
    rows[0].op='changed';
    assert.equal(events.speechEvents()[0].op,'grant');
    events.clearSpeechEvents();
    assert.deepEqual(events.speechEvents(),[]);
    const {reader:r,node,sent,receive,disconnect,context}=setup();
    const c=r.channel;
    let count=0;
    r.requestPlaybackLock('manual',granted=>assert.equal(granted,false));
    assert.equal(sent.length,1,'missing service cannot self-grant');
    receive({op:'state',health:'online',state:{items:[]},profile:'profileA1'});
    await c.sample();
    assert.equal(sent.length,1,'hydration is silent');
    c.begin();
    context.location.pathname='/c/history';
    node.textContent='Other historical exchange';
    await c.sample();
    assert.equal(c.pending,null);
    assert.equal(sent.length,1,'navigating to a different chat cancels the old turn');
    c.begin();
    node.textContent='First phrase. Second phrase.';
    r.getAuditState=()=> 'streaming';
    await c.sample();
    assert.equal(sent.length,1,'no premature completion');
    r.getAuditState=()=> 'idle';
    c.pending.last=0;
    await c.sample();
    clearTimeout(c.timer);
    assert.equal(sent.at(-1).op,'ready');
    assert.equal(sent.at(-1).auto,true);
    assert.ok(!JSON.stringify(sent).includes('First phrase'));
    assert.equal(r.splitSpeechChunk(node.textContent).chunkText,'First phrase.');
    assert.equal(r.getEffectiveQueueLookahead(),0);
    r.requestPlaybackLock('manual',granted=>{if(granted)count++;});
    const request=sent.at(-1);
    assert.equal(request.op,'manual');
    const grant={op:'grant',token:'token1',kind:'read',item:{id:request.id}};
    receive(grant);
    receive(grant);
    assert.equal(count,1);
    receive({op:'yield',when:'now',token:'stale'});
    assert.ok(c.grant);
    receive({op:'yield',when:'sentence',token:'token1'});
    assert.ok(c.grant,'await boundary');
    r.speechSynthesis.pending=true;
    assert.equal(c.boundary(2,14),true);
    assert.notEqual(sent.at(-1).op,'stopped');
    r.speechSynthesis.pending=false;
    await delay(150);
    assert.equal(sent.at(-1).op,'stopped');
    assert.equal(sent.at(-1).offset,14);
    assert.equal(sent.at(-1).natural,false);
    assert.equal(c.grant,null);
    receive(grant);
    assert.equal(c.grant,null,'cannot replay a retired grant');
    c.request(()=>{});
    const second={...grant,item:{id:sent.at(-1).id},token:'fenced',leaseMs:90000};
    receive(second);
    c.expires=0;
    receive({op:'renewed',token:'stale'});
    assert.equal(c.allowed(),false,'expired grant fences itself before starting more speech');
    assert.equal(sent.at(-1).token,'fenced');
    assert.equal(sent.at(-1).natural,false);
    const lost={op:'yield',when:'now',token:'undelivered',item:{doc:c.doc,profile:c.profile}};
    receive({...lost,item:{...lost.item,doc:'olderDoc'}});
    assert.equal(sent.at(-1).token,'fenced','must not release another document');
    r.speechSynthesis.pending=true;
    receive(lost);
    assert.equal(sent.at(-1).token,'fenced','must wait until local speech is drained');
    r.speechSynthesis.pending=false;
    await delay(130);
    assert.equal(sent.at(-1).token,'undelivered');
    assert.equal(sent.at(-1).unstarted,true);
    // An old poll completing after a replacement grant cannot release that grant.
    r.speechSynthesis.pending=true;
    receive({...lost,token:'polling'});
    assert.equal(c.draining.token,'polling');
    c.request(()=>{});
    const newer={...grant,item:{id:sent.at(-1).id},token:'newer'};
    receive(newer);
    r.speechSynthesis.pending=false;
    await delay(150);
    assert.equal(c.draining,null);
    assert.equal(c.grant.token,'newer');
    assert.ok(!sent.some(m=>m.op==='stopped' && m.token==='polling'));
    c.halt(false);
    assert.equal(sent.at(-1).token,'newer');

    // A pass that yields its turn is still resumable at its loop start.
    const originalNode={isConnected:true};
    const loopItem={id:'loopItem01',paragraph:0,offset:9};
    c.refs.set(loopItem.id,{registered:true,node:originalNode});
    c.grant={...grant,item:loopItem,token:'loopToken'};
    c.when='loop';
    r.CONFIG.LOOP_ON_END=false;
    r.CONFIG.AUTO_READ_LOOP_CURRENT_MESSAGE=true;
    r.paragraphsList=[{text:'loop source'}];
    r.getAssistantParagraphs=()=>r.paragraphsList;
    r.refreshParagraphsIfNeeded=()=>{};
    r.resolveAutoReadStartForMessage=()=>({paragraphIndex:0,startCharIndex:9});
    let restart;
    r.readFromParagraph=(i,options)=>{restart=[i,options.startCharIndex]};
    assert(c.boundary(0,9,true));
    assert.equal(sent.at(-1).loop,true);
    assert.equal(sent.at(-1).natural,true);
    assert.equal(c.refs.get(loopItem.id)?.node,originalNode);
    receive({...grant,item:loopItem,token:'returnedLoop'});
    assert.deepEqual(restart,[0,9]);
    c.halt(true);
    receive({op:'state',health:'online',state:{items:[]},profile:'profileA1'});
    assert(!c.refs.has(loopItem.id));
    let summaryCalls=0, announcement;
    context.chrome.runtime.sendMessage=async m=>{
        summaryCalls++;
        assert.equal(m.token,'summaryToken');
        return {summary:'A short local digest.'};
    };
    r.triggerTTS=text=>{announcement=text;};
    node.textContent='Certainly! One two three four five six seven eight nine ten eleven twelve.';
    for (const [alert,expected] of [
        ['name','New response in Example.'],
        ['preview','New response in Example. One two three four five six seven eight nine ten'],
        ['summary','New response in Example. A short local digest.']
    ]) {
        const m={alert,words:10,token:'summaryToken'};
        c.grant=m;
        await c.announce(m,{node});
        assert.equal(announcement,expected);
    }
    assert.equal(summaryCalls,1);
    context.chrome.runtime.sendMessage=async()=>{throw Error('model unavailable');};
    await c.announce(c.grant,{node});
    assert.match(announcement,/nine ten$/);
    c.grant=null;

    let resolve;
    r.getSelectedServerVoiceId=()=> 'server';
    r.normalizeTextForServerTts=t=>t;
    r.generateServerRequestId=()=> 'request';
    r.playbackSessionId=1;
    r.getSafeServerSpeed=()=>1;
    r.normalizeServerBaseUrl=()=> 'http://localhost';
    r.stopServerAudioPlayback=r.clearServerSentenceCache=()=>{};
    r.sendRuntimeMessageAsync=()=>new Promise(done=>{resolve=done;});
    r.base64ToUint8Array=()=>assert.fail('cancelled response must not decode');
    const pending=r.playServerSingleUtterance('Sample');
    r.advancePlaybackSession('cancel');
    resolve({ok:true,pcmBase64:'abc'});
    await pending;
    disconnect();
    assert.equal(c.health,'Disconnected');
    console.log('PASS coordinated speech, completion, privacy, delayed stop and stale server audio');
})().catch(e=>{console.error(e);process.exitCode=1;});

// Match explicit reader sites only, regardless of unrelated host permissions.
{
    const code = require('node:fs').readFileSync('edge-extension/coordinator.js','utf8');
    const manifest = require('./edge-extension/manifest.json');
    const config = JSON.parse(JSON.stringify(manifest));
    config.content_scripts.push({matches:['https://reader.example/*','https://*.other.example/*'],js:['modules/16-coordination.js']});
    config.host_permissions.push('https://unrelated.example/*');
    let connect;
    const runtime = {id:'reader',getManifest:()=>config,onConnect:{addListener:listener=>{connect=listener;}}};
    require('node:vm').runInNewContext(
        code.slice(code.indexOf('function isReaderPage('),code.indexOf('chrome.commands?.onCommand')),
        {URL,chrome:{runtime},initialized:{then(){}}});
    function accepts(url,frameId=0,id='reader') {
        let registered=false;
        connect({name:'tts-reader',sender:{url,frameId,id,tab:{id:8}},
            onDisconnect:{addListener(){}},onMessage:{addListener(){registered=true;}}});
        return registered;
    }
    assert.equal(accepts('https://reader.example/',1),false);
    assert.equal(accepts('https://reader.example/',0,'other'),false);
    for (const url of ['https://reader.example/foo','https://chatgpt.com/','file:///C:/sample.txt','http://localhost:3000/']) {
        assert.equal(accepts(url),true,url);
    }
    for (const url of ['https://reader.example.invalid/', 'https://reader.example@invalid.example/',
        'https://unrelated.example/', 'http://reader.example/', 'https://sub.other.example/', 'data:,', 'file://remote/share']) {
        assert.equal(accepts(url),false,url);
    }
}
