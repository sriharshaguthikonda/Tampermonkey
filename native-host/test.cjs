// Compile into a private test namespace. No registration, no production state.
const assert = require('node:assert/strict');
const child = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {setTimeout:delay} = require('node:timers/promises');
const {randomUUID} = require('node:crypto');
const {once} = require('node:events');
const root = fs.mkdtempSync(path.join(os.tmpdir(),'reader-'));
const exe = path.join(root,'TtsHost.exe');
const origin = 'chrome-extension://' + 'a'.repeat(32) + '/';
const proxies = [];
function launch() {
    const proc = child.spawn(exe,[origin],{windowsHide:true});
    proxies.push(proc);
    proc.stderr.on('data',d=>process.stderr.write(d));
    return proc;
}
function client(letter) {
    const proc=launch(), messages=[];
    let buffer=Buffer.alloc(0);
    proc.stdout.on('data',chunk=>{
        buffer=Buffer.concat([buffer,chunk]);
        while (buffer.length >= 4) {
            const length=buffer.readUInt32LE();
            assert.ok(length > 0 && length <= 524288);
            if (buffer.length < length+4) break;
            const m=JSON.parse(buffer.subarray(4,length+4).toString());
            assert.equal(m.v,1);
            messages.push(m);
            buffer=buffer.subarray(length+4);
        }
    });
    const send = payload => {
        const body = Buffer.from(JSON.stringify({v:1,profile:'profile'+letter+'1',tab:1,doc:'document'+letter+'1',...payload}));
        const size=Buffer.alloc(4);
        size.writeUInt32LE(body.length);
        proc.stdin.write(size.subarray(0,2));
        proc.stdin.write(Buffer.concat([size.subarray(2),body]));
    };
    const next = async (op,predicate=()=>true) => {
        for(let n=0;n<500;n++) {
            const index=messages.findIndex(m=>m.op===op && predicate(m));
            if (index>=0) return messages.splice(index,1)[0];
            if (proc.exitCode!==null) throw new Error('Proxy exited '+proc.exitCode);
            await delay(15);
        }
        throw new Error('No '+op+' for '+letter+'; last packets '+JSON.stringify(messages.slice(-2)));
    };
    send({op:'hello',connection:randomUUID()});
    send({op:'online'});
    return {send,next,proc,async none(op,ms=200) {
        await delay(ms);
        assert.ok(!messages.find(m=>m.op===op),'Unexpected '+op);
    }};
}

async function exercise(a,b) {
    a.send({op:'manual',id:'manualA11'});
    const manual=await a.next('grant');
    assert.equal(manual.kind,'read');
    a.send({op:'heartbeat',token:manual.token});
    assert.equal((await a.next('renewed')).token,manual.token);
    b.send({op:'ready',id:'readyB21',auto:true});
    assert.equal((await a.next('yield')).when,'sentence');
    await b.none('grant');
    a.send({op:'stopped',token:manual.token,natural:false,paragraph:1,offset:19});
    const chime=await b.next('grant');
    assert.equal(chime.kind,'alert');
    assert.equal(chime.alert,'chime');
    b.send({op:'ready',id:'readyB21',auto:true});
    b.send({op:'stopped',token:chime.token,natural:true});
    let returned=await a.next('grant');
    assert.equal(returned.item.offset,19);
    assert.equal(returned.item.paragraph,1);
    await b.none('grant');
    // Same alert, but this time synthesis failed before the sentence played.
    b.send({op:'ready',id:'failedChime',auto:false});
    assert.equal((await a.next('yield')).when,'sentence');
    a.send({op:'stopped',token:returned.token,natural:false,failed:true,paragraph:2,offset:27});
    const alert=await b.next('grant');
    assert.equal(alert.kind,'alert');
    b.send({op:'stopped',token:alert.token,natural:true});
    await a.none('grant');
    await b.next('state', m => m.state.items.some(i => i.id==='manualA11' && i.failed && i.status==='interrupted'));
    b.send({op:'play',id:'manualA11'});
    returned=await a.next('grant');
    assert.equal(returned.item.id,'manualA11');
    assert.equal(returned.item.offset,27);
    assert.equal(returned.item.failed,false);
    assert.equal(returned.item.paragraph,2);
    b.send({op:'focus',id:'readyB21'});
    assert.equal((await b.next('focus')).item.id,'readyB21');
    b.send({op:'manual',id:'manualB21'});
    assert.equal((await a.next('yield')).when,'now');
    a.send({op:'stopped',token:manual.token,natural:true});
    await b.none('grant');
    a.send({op:'stopped',token:returned.token,natural:false});
    const priority=await b.next('grant');
    assert.equal(priority.item.id,'manualB21');
    b.send({op:'settings',mode:'queue',alert:'none',words:200,resume:true});
    await a.next('state',m=>m.state.mode==='queue' && m.state.words===100);
    for (const id of ['queueA01','queueA01']) a.send({op:'ready',id,auto:true});
    assert.equal((await a.next('alreadySeen')).id,'queueA01');
    assert.equal((await b.next('yield')).when,'loop');
    await a.none('grant');
    b.send({op:'stopped',token:priority.token,natural:true,loop:true});
    for (const id of ['queueA01','queueA02']) {
        const queued=await a.next('grant');
        assert.equal(queued.item.id,id);
        assert.equal(queued.kind,'read');
        // Even the last queued reply must not steal the original loop.
        assert.equal((await a.next('yield')).when,'loop');
        if (id==='queueA01') a.send({op:'ready',id:'queueA02',auto:true});
        a.send({op:'stopped',token:queued.token,natural:true,loop:true});
    }
    const original=await b.next('grant');
    assert.equal(original.kind,'read');
    assert.equal(original.item.id,priority.item.id);
    assert.equal(original.item.offset,0);
    assert.notEqual(original.token,priority.token);
    b.send({op:'stopped',token:original.token,natural:true});
    a.send({op:'ready',id:'queueA01',auto:true});
    await a.none('grant');
    a.send({op:'settings',mode:'continue',alert:'none',words:20,resume:true});
    a.send({op:'manual',id:'pauseTest'});
    const first=await a.next('grant');
    b.send({op:'pause',request:'pauseCommand01'});
    assert.equal((await a.next('yield')).when,'now');
    a.send({op:'stopped',token:first.token,natural:false,paragraph:3,offset:11});
    await b.next('state',m=>m.state.paused && !m.state.active);
    b.send({op:'ready',id:'whilePaused',auto:true});
    await b.none('grant');
    b.send({op:'resume'});
    const resumed=await a.next('grant');
    assert.equal(resumed.item.offset,11);
    assert.notEqual(resumed.token,first.token);
    b.send({op:'pause',request:'pauseCommand01'});
    await a.none('yield');
    b.send({op:'stop'});
    await a.next('yield');
    a.send({op:'stopped',token:resumed.token,natural:false});
    await a.next('state',m=>m.state.paused && !m.state.active && m.state.items.some(i=>i.id==='whilePaused'));
}

async function interruptTest(a, b) {
    a.send({ op: "settings", mode: "interrupt", alert: "none", words: 20, resume: false });
    a.send({ op: "manual", id: "test001A" });

    const gA = await a.next("grant");
    assert.equal(gA.kind, "read");
    assert.equal(gA.item.id, "test001A");
    assert.ok(gA.token);

    await b.none("grant", 150);

    b.send({ op: "ready", id: "test002B", auto: true });
    b.send({ op: "ready", id: "test003C", auto: true });

    const y = await a.next("yield");
    assert.equal(y.when, "sentence");
    assert.ok(y.token);
    await a.none("yield", 150);
    await b.none("grant", 150);

    a.send({ op: "stopped", token: "bogus-token", natural: false, paragraph: 1, offset: 12 });
    await b.none("grant", 150);

    a.send({ op: "stopped", token: gA.token, natural: false, paragraph: 1, offset: 12 });

    const gB = await b.next("grant");
    assert.equal(gB.item.id, "test003C");
    assert.ok(gB.token);
    assert.equal(gB.kind,"read");

    b.send({ op: "stopped", token: gB.token, natural: true, paragraph: 1, offset: 12 });

    await a.none("grant", 150);
    await b.none("grant", 150);
}

const pauseDuringAlert = async (a, b) => {
    a.send({ op: "settings", mode: "continue", alert: "preview", words: 20, resume: true });
    a.send({ op: "manual", id: "pauseA13" });
    const g = await a.next("grant");
    b.send({ op: "ready", id: "previewB2", auto: true });
    const y1 = await a.next("yield");
    assert.equal(y1.when, "sentence");
    a.send({ op: "stopped", token: g.token, natural: false, paragraph: 2, offset: 70 });
    const alert = await b.next("grant");
    assert.equal(alert.kind, "alert");
    b.send({ op: "pause" });
    const y2 = await b.next("yield");
    assert.equal(y2.token,alert.token);
    assert.equal(y2.when,"now");
    // A different profile cannot stop B, even when it knows the token.
    a.send({ op: "stopped", token: y2.token, natural: false });
    await a.none("grant",120);
    b.send({op:"stopped",token:y2.token,natural:false});
    await b.none("grant",120);
    await a.none("grant",120);
    b.send({ op: "resume" });
    const r = await a.next("grant");
    assert.equal(r.kind, "read");
    assert.equal(r.item.id, g.item.id);
    assert.equal(r.item.paragraph, 2);
    assert.equal(r.item.offset, 70);
    a.send({ op: "stopped", token: g.token, natural: false, paragraph: 2, offset: 70 });
    a.send({ op: "stop" });
    const y3 = await a.next("yield");
    assert.equal(y3.token, r.token);
    a.send({op:"stopped",token:r.token,natural:false});
};

async function notificationPolicy(a,b) {
    const muted={op:'settings',mode:'continue',alert:'chime',words:20,resume:true,mute:true};
    a.send(muted);
    a.send({op:'manual',id:'quietA001'});
    const reading=await a.next('grant');
    b.send({op:'ready',id:'silentB01',auto:true});
    const unread=m=>m.state.items.some(i=>i.id==='silentB01' && i.status==='unread');
    await b.next('state',m=>m.state.mute && unread(m));
    await a.none('yield',120);
    await b.none('grant',120);
    b.send({...muted,mode:'queue',alert:'preview'});
    b.send({op:'ready',id:'quietB002',auto:true});
    const y=await a.next('yield');
    assert.equal(y.when,'loop','mute allows queue handoff without an alert');
    a.send({op:'stopped',token:reading.token,natural:true});
    const queued=await b.next('grant');
    assert.equal(queued.kind,'read');
    assert.equal(queued.item.id,'quietB002');
    b.send({op:'stopped',token:queued.token,natural:true});
    b.send({...muted,mute:false,alert:'none'});
    await a.next('state',m=>unread(m) && !m.state.active && !m.state.mute && m.state.alert==='none');
}

async function streamTurn(a,b) {
    a.send({op:'settings',mode:'queue',alert:'none',words:20,resume:true});
    a.send({op:'manual',id:'oldLoop01'});
    const first=await a.next('grant');
    b.send({op:'ready',id:'otherTurn',auto:true,partial:true,follow:true});
    await a.none('yield');
    await b.none('grant');
    a.send({op:'ready',id:'newTurn01',auto:true,partial:true,follow:true});
    assert.equal((await a.next('yield')).when,'sentence');
    a.send({op:'stopped',token:'oldtoken',natural:true});
    await a.none('grant');
    a.send({op:'stopped',token:first.token,natural:false});
    const next=await a.next('grant');
    assert.equal(next.item.id,'newTurn01');
    b.send({op:'ready',id:'otherTurn',auto:true});
    assert.equal((await a.next('yield')).when,'loop');
    a.send({op:'stopped',token:next.token,natural:true});
    const other=await b.next('grant');
    assert.equal(other.item.id,'otherTurn');
    b.send({op:'stopped',token:other.token,natural:true});
    await b.next('state',m=>m.seq>other.seq && !m.state.active);
    await a.none('grant');
}

async function main() {
    const compiler=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
    // Compile the clock checks into the isolated test executable, with no production clock override.
    const clock=path.join(root,'ClockTest.cs');
    fs.writeFileSync(clock,`static partial class Hub {
        public static int CheckClock() {
            var m=new Message {quietEnabled=true,quietFrom=1320,quietUntil=420};
            if(!ApplyQuiet(m) || !QuietAt(1320) || !QuietAt(0) || !QuietAt(419) || QuietAt(420) || QuietAt(1319)) return 10;
            m.quietFrom=600; m.quietUntil=600;
            if(ApplyQuiet(m) || !QuietAt(0)) return 11;
            m.quietUntil=660;
            if(!ApplyQuiet(m) || QuietAt(599) || !QuietAt(600) || QuietAt(660)) return 12;
            m.quietUntil=1440;
            if(ApplyQuiet(m) || QuietAt(660)) return 13;
            m.quietEnabled=false; m.quietUntil=660;
            return ApplyQuiet(m) && !QuietAt(600) ? 0 : 14;
        }
    }
    class ClockTest {
        public static int Main(string[] args) {
            return args.Length==1 && args[0]=="--clock-test" ? Hub.CheckClock() : Program.Main(args);
        }
    }`);
    child.execFileSync(compiler,['/nologo','/target:exe','/define:TEST,SHORT_LEASE','/r:System.Web.Extensions.dll','/out:'+exe,
        '/main:ClockTest',clock,
        ...fs.readdirSync(__dirname).filter(f=>f.endsWith('.cs')).map(f=>path.join(__dirname,f))],
        {windowsHide:true,stdio:'inherit'});
    assert.equal(child.spawnSync(exe,['--clock-test'],{windowsHide:true}).status,0,'quiet hours boundaries');
    fs.writeFileSync(path.join(root,'Edge.json'),JSON.stringify({
        name:'com.chatgptttsreader.coordinator',path:exe,allowed_origins:[origin]
    }));
    assert.equal(child.spawnSync(exe,[origin.replace('aaa','bbb')],{windowsHide:true}).status,2);
    const a=client('A'),b=client('B');
    const [first,other]=await Promise.all([a.next('state'),b.next('state')]);
    assert.equal(first.epoch,other.epoch,'Expected one broker');
    assert.equal(first.state.alert,'chime');
    await exercise(a,b);
    await interruptTest(a,b);
    await pauseDuringAlert(a,b);
    await notificationPolicy(a,b);
    await streamTurn(a,b);
    a.send({op:'manual',id:'disconnectA',title:'Transient title'});
    const g=await a.next('grant');
    a.proc.stdin.end();
    await b.next('state',m=>m.state.blocked);
    b.send({op:'manual',id:'blockedRequest'});
    await b.none('grant');
    const a2=client('A');
    await a2.next('state');
    a2.send({op:'stopped',token:g.token,natural:false});
    const pending=await b.next('grant');
    assert.equal(pending.item.id,'blockedRequest');
    const expired=await b.next('yield');
    assert.equal(expired.token,pending.token);
    assert.equal(expired.when,'now');
    await b.next('state',m=>m.state.blocked && m.state.active?.id==='blockedRequest');
    b.send({op:'stopped',token:pending.token,natural:false});
    await b.next('state',m=>!m.state.blocked && m.state.items.some(i=>i.id==='blockedRequest' && i.status==='interrupted'));
    assert.ok(!fs.readFileSync(path.join(root,'session.json'),'utf8').includes('Transient title'));
    const bad=launch();
    const closed=once(bad,'exit');
    bad.stdin.end(Buffer.from([255,255,255,127]));
    assert.equal((await closed)[0],0);
    await Promise.all([a2,b].map(({proc})=>{
        const exit=once(proc,'exit');
        proc.stdin.end();
        return exit;
    }));
    await delay(1800);
    const broker=child.spawn(exe,['--broker'],{windowsHide:true});
    await delay(500);
    const c=client('C');
    const restarted=await c.next('state');
    assert.notEqual(first.epoch,restarted.epoch);
    c.send({op:'manual',id:'crashA001'});
    const lost=await c.next('grant');
    const exit=once(c.proc,'exit');
    assert.equal(broker.kill(),true,'only the explicitly spawned test broker');
    await exit;
    const d=client('D');
    const saved=await d.next('state');
    assert.equal(saved.state.blocked,true);
    assert.equal(saved.state.active.id,lost.item.id);
    d.send({op:'manual',id:'noReclaim'});
    await d.none('grant');
    d.send({op:'confirmSilent'});
    await d.next('state',m=>m.state.paused && !m.state.blocked);
    await d.none('grant');
    d.send({op:'manual',id:'newGrant1'});
    assert.equal((await d.next('grant')).item.id,'newGrant1');
    console.log('PASS two native clients, framing, playback modes, stale ACK, loss, recovery and metadata privacy');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
    for(const p of proxies) if (!p.stdin.destroyed) p.stdin.end();
    for (let n=0;n<60;n++) {
        try { fs.rmSync(root,{recursive:true,force:true});return; } catch { await delay(150); }
    }
    throw new Error('Test broker did not exit: '+root);
});
