// Windows integration test. Uses a temporary host name, HKCU keys, build and browser profiles.
// Set PLAYWRIGHT_PATH to a local playwright package if it isn't installed in this project.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reader-edge-'));
const name = 'com.chatgptttsreader.test' + require('node:crypto').randomBytes(8).toString('hex');
const base = 'com.chatgptttsreader.coordinator';
const contexts = [], errors = [];
const script = path.join(root,'install.ps1');
const host = path.join(root,'Native');
let registered = false;
function install(...args) {
    const env = {...process.env};
    // Let Windows PowerShell load its own modules when invoked from pwsh via Node.
    for (const key of Object.keys(env)) if (key.toLowerCase()==='psmodulepath') delete env[key];
    execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File',script,...args],
        {env,windowsHide:true,stdio:'pipe'});
}
function prepare() {
    for (const f of fs.readdirSync(__dirname).filter(x=>x.endsWith('.cs') || x==='install.ps1')) {
        const source = fs.readFileSync(path.join(__dirname,f),'utf8').replaceAll(base,name)
            .replace("$env:LOCALAPPDATA 'TTSReader\\Native'", "$PSScriptRoot 'Native'")
            .replace('/nologo /target:exe','/nologo /define:TEST /target:exe');
        if (f === 'install.ps1') {
            assert.ok(source.includes("$PSScriptRoot 'Native'") && source.includes('/define:TEST') && source.includes(name));
        }
        fs.writeFileSync(path.join(root,f),source);
    }
    fs.cpSync(path.join(__dirname,'../edge-extension'),path.join(root,'edge-extension'),{recursive:true});
    // Explicit extra site in this test build only. The page is always intercepted.
    const manifestFile = path.join(root,'edge-extension/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestFile,'utf8'));
    manifest.host_permissions.push('https://reader.example/*');
    for (const script of manifest.content_scripts) script.matches.push('https://reader.example/*');
    fs.writeFileSync(manifestFile,JSON.stringify(manifest));
    const worker = path.join(root,'edge-extension/coordinator.js');
    // Fault injection is confined to the disposable build. The production
    // service worker has no test message or externally callable control.
    const source=fs.readFileSync(worker,'utf8').replace(base,name) + `
        const testWorkerId = crypto.randomUUID();
        chrome.runtime.onMessage.addListener((message, sender, reply) => {
            if (message.action === 'testWorkerId') reply(testWorkerId);
        });
    `;
    const hook="if (m.op === 'grant' && globalThis.dropOneGrant) { globalThis.dropOneGrant=false; return lost('Test disconnect'); }";
    assert.ok(source.includes("if (bridge !== native) return;"));
    fs.writeFileSync(worker,source.replace("if (m.op === 'duplicate')",hook+"\n        if (m.op === 'duplicate')"));
    const bootstrap=path.join(root,'edge-extension/modules/99-bootstrap.js');
    const boot=fs.readFileSync(bootstrap,'utf8');
    const anchor='chrome.storage.sync.get(null, (items) => {';
    assert.ok(boot.includes(anchor));
    fs.writeFileSync(bootstrap,boot.replace(anchor,
        '(' + interceptInitialRead.toString() + ')(TTSReader, (items) => {'));
    fs.copyFileSync(path.join(__dirname,'../build.js'),path.join(root,'build.js'));
    execFileSync(process.execPath,[path.join(root,'build.js')],{stdio:'inherit'});
}
// Runs in the disposable build's isolated content world. No real clipboard or account.
function interceptInitialRead(reader, callback) {
    if (location.pathname !== '/c/tts-paste-probe') return chrome.storage.sync.get(null,callback);
    const probe=window.__bootProbe={calls:0,listeners:0,pastes:0,release:callback};
    const init=reader.init.bind(reader);
    reader.init=()=>{
        probe.calls++;
        const add=document.addEventListener;
        document.addEventListener=function(type,...args) {
            if (type==='paste') probe.listeners++;
            return add.call(this,type,...args);
        };
        try { return init(); } finally { document.addEventListener=add; }
    };
    const apply=reader.applyPromptText.bind(reader);
    reader.applyPromptText=(text,opts)=>{probe.pastes++;return apply(text,opts);};
    if (location.search==='?throw') {
        const setter=reader.setGlobalPasteEnabled;
        reader.setGlobalPasteEnabled=()=>{
            reader.setGlobalPasteEnabled=setter;
            probe.threw=true;
            throw Error('fixture setter failure');
        };
        callback({});
    }
}

async function pasteBootstrap(a) {
    const page=await a.context.newPage();
    const html=fs.readFileSync(path.join(__dirname,'../fixtures/chatgpt.com/2026-09-21-composing/conversation.html'),'utf8');
    const url='https://chatgpt.com/c/tts-paste-probe';
    await page.route('**/*',route=>route.request().url().split('?')[0]===url ?
        route.fulfill({contentType:'text/html',body:'<!doctype html><title>Paste probe</title>'+
            '<aside data-state="open">Sidebar</aside><main>'+html+'</main>'}) : route.abort());
    const probe=(action='state')=>a.worker.evaluate(async ({url,action})=>{
        const [tab]=await chrome.tabs.query({url:url+'*'});
        const [entry]=await chrome.scripting.executeScript({target:{tabId:tab.id},args:[action],func:act=>{
            const p=window.__bootProbe, r=window.__TTSNS.TTSReader;
            if (act==='release') p.release({settingsByProfile:{chatgpt:{
                globalPasteEnabled:true,niceAutoPasteEnabled:false,regularPasteEnabled:true,regularAutoSend:false
            }}});
            return [p.calls,p.listeners,p.pastes,!!p.threw,r.CONFIG.GLOBAL_PASTE_ENABLED];
        }});
        return entry.result;
    },{url,action});
    try {
        await page.goto(url+'?throw');
        await page.locator('#tts-control-panel').waitFor({state:'attached'});
        assert.deepEqual((await probe()).slice(0,4),[1,1,0,true]);
        await page.goto(url);
        await page.locator('#tts-control-panel').waitFor({state:'attached'});
        assert.deepEqual(await probe('release'),[1,1,0,false,true]);
        const draft=page.locator('[data-oracle="composer"]');
        await draft.evaluate(node=>{node.textContent='';});
        const paste=role=>page.evaluate(role=>{
            const node=document.createElement(role==='editor'?'textarea':'div');
            node.textContent='Protected area';
            node.style.cssText='position:fixed;left:0;top:0';
            if (role) node.setAttribute('role',role==='editor'?'textbox':role);
            document.body.append(node);
            if (role==='editor') node.focus();
            else document.activeElement.blur();
            const data=new DataTransfer();
            data.setData('text/plain','A neutral sentence.');
            const allowed=node.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
            node.remove();
            return allowed;
        },role);
        for (const role of ['dialog','menu','editor']) assert.equal(await paste(role),true,role);
        assert.equal((await probe())[2],0);
        assert.equal(await paste(''),false);
        assert.equal((await draft.innerText()).trim(),'A neutral sentence.');
        assert.deepEqual(await probe(),[1,1,1,false,true]);
        const original=await a.worker.evaluate(()=>chrome.storage.sync.get('settingsByProfile'));
        const change=enabled=>a.worker.evaluate(async enabled=>{
            const {settingsByProfile:profiles={}}=await chrome.storage.sync.get('settingsByProfile');
            await chrome.storage.sync.set({settingsByProfile:{...profiles,chatgpt:{
                ...profiles.chatgpt,globalPasteEnabled:enabled
            }}});
        },enabled);
        try {
            await change(true);
            await page.reload();
            await page.locator('#tts-control-panel').waitFor({state:'attached'});
            await change(false);
            for (let n=0;n<40 && (await probe())[4];n++) await delay(50);
            assert.equal((await probe())[4],false,'new paste preference delivered');
            assert.deepEqual(await probe('release'),[1,1,0,false,false],'late read lost the newer preference');
        } finally {
            await a.worker.evaluate(saved=>saved.settingsByProfile ? chrome.storage.sync.set(saved)
                : chrome.storage.sync.remove('settingsByProfile'),original);
        }
        console.log('PASS bootstrap timeout, throwing setter, late settings, one paste, dialog/menu/editor guards');
    } finally { await page.close(); }
}
async function open(channel, panel, executablePath, profileDir='') {
    const ext = path.join(root,'dist',channel);
    const context = await chromium.launchPersistentContext(profileDir,{
        ...(executablePath ? {executablePath} : {channel:'msedge'}),headless:true,timeout:25000,
        args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--no-first-run','--disable-background-networking']
    });
    contexts.push(context);
    context.setDefaultTimeout(10000);
    const match = w=>w.url().startsWith('chrome-extension://') && w.url().endsWith('/background.js');
    const worker = context.serviceWorkers().find(match) || await context.waitForEvent('serviceworker',{predicate:match});
    const id = new URL(worker.url()).host;
    const ui = await context.newPage();
    ui.on('pageerror',e=>errors.push(e.message));
    await ui.goto(new URL(panel,worker.url()).href);
    await ui.locator('#ttsp').waitFor();
    assert.ok((await ui.locator('#ttsp code').textContent()).includes(id));
    return {id,worker,ui,context,version:context.browser().version()};
}
async function fixture(owner, label) {
    const {context}=owner;
    const page = await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('http://127.0.0.1:57319/**',r=>r.fulfill({contentType:'text/html',
        body:'<!doctype html><title>Fixture '+label+'</title><main><p>First complete sentence. Another sentence follows.</p><p>Last paragraph here.</p></main>'}));
    await page.goto('http://127.0.0.1:57319/'+label);
    const run = (action='view',arg=null)=>owner.worker.evaluate(async ({label,action,arg})=>{
        const tab = (await chrome.tabs.query({url:'http://127.0.0.1/*'})).find(t=>t.url.endsWith('/'+label));
        const [result] = await chrome.scripting.executeScript({target:{tabId:tab.id},args:[action,arg],func:(action,arg)=>{
            const r=window.__TTSNS?.TTSReader;
            if (!r?.channel) return {health:'starting'};
            const c=r.channel;
            if (action==='setup') {
                // Only substitute the sound device. Exercise the real reader, stop and callback paths.
                r.CONFIG.LOOP_ON_END=false;
                r.CONFIG.AUTO_READ_START_SKIP_AMOUNT=0;
                r.isServerVoiceSelected=()=>false;
                r.testAudio=[];
                r.speechSynthesis={
                    speaking:false,pending:false,getVoices:()=>[],
                    speak(u) {
                        if (this.speaking) throw Error('Overlapping utterances');
                        this.speaking=true;this.current=u;r.testAudio.push(u.text);u.onstart?.();
                    },
                    cancel(){this.speaking=false;this.old=this.current;this.current=null;}
                };
            }
            if (action==='play') r.startReadingFromTop();
            if (action==='status') {
                r.CONFIG.AUTO_READ_NEW_MESSAGES=arg!=='off';
                r.replyStream=arg==='waiting' ? {waiting:true} : null;
                r.serverRetry=arg==='failed' ? {failed:true} : null;
            }
            if (action==='voice') {
                const synth=window.speechSynthesis;
                const local=synth.getVoices().find(v=>v.localService && v.lang.startsWith('en'));
                if (!local) throw Error('Native voice check requires a local English voice');
                r.speechSynthesis=synth;
                r.isServerVoiceSelected=()=>false;
                r.resolvePreferredVoice=()=>local;
                r.getSpeechVolume=()=>0;
                r.getSafeSpeechRate=()=>arg;
                r.testAudio=[];
                const speak=synth.speak.bind(synth);
                synth.speak=u=>{
                    if (!u.voice?.localService || u.volume!==0) throw Error('Expected a silent local voice');
                    for (const name of ['start','end','error']) u.addEventListener(name,()=>r.testAudio.push(name));
                    speak(u);
                };
                r.startReadingFromTop();
            }
            if (action==='server') {
                r.isServerVoiceSelected=()=>true;
                r.getSelectedServerVoiceId=()=>'fixture';
                // Five seconds of silent 16-bit mono PCM through Edge's actual Web Audio graph.
                r.sendRuntimeMessageAsync=async()=>({ok:true,pcmBase64:btoa('\0'.repeat(160000)),sampleRate:16000});
                r.triggerTTS('Locally generated test audio.');
                r.testContext=r.serverAudioContext;
            }
            if (action==='end') {
                const synth=r.speechSynthesis;
                synth.speaking=false;
                const u=synth.current;
                synth.current=null;
                u?.onend?.();
            }
            if (action==='late') r.speechSynthesis.old?.onend?.();
            if (action==='notify') {
                c.refs.set(arg,{node:document.querySelector('main')});
                c.send({op:'ready',id:arg,title:document.title,auto:false});
            }
            if (r.serverAudioContext) r.testContext=r.serverAudioContext;
            return {health:c.health,profile:c.profile,kind:c.grant?.kind,busy:c.busy,when:c.when,graph:r.testContext?.state,
                speaking:r.speechSynthesis.speaking,log:r.testAudio,paragraphs:r.paragraphsList.length};
        }});
        if(result.error) throw new Error(result.error.message);
        return result.result;
    },{label,action,arg});
    const until = async predicate=>{
        let last;
        for (let i=0;i<85;i++) {
            last=await run('view');
            if (predicate(last)) return last;
            await delay(120);
        }
        throw new Error('Timed out '+label+' '+JSON.stringify(last));
    };
    await until(x=>x?.health==='online');
    await run('setup');
    return {run,until,page};
}
async function copyContrast(page) {
    for (const colorScheme of ['light','dark','light']) {
        await page.emulateMedia({colorScheme});
        // The System theme follows the browser's asynchronous media query event.
        await page.waitForFunction(value => document.querySelector('#tts-control-panel').dataset.scheme === value, colorScheme);
        for (const id of ['tts-copy-transcript-btn','tts-copy-selection-btn']) {
            const button = page.locator('#'+id);
            await button.focus();
            const result = await button.evaluate(el => {
                const style = getComputedStyle(el);
                const luminance = color => {
                    const [r,g,b] = color.match(/[0-9.]+/g).map(Number).map(v => v/255)
                        .map(c => c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
                    return .2126*r + .7152*g + .0722*b;
                };
                const ratio = (a,b) => (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
                const fg = luminance(style.color), bg = luminance(style.backgroundColor);
                return { contrast:ratio(fg,bg), light:fg<bg, focus:parseFloat(style.outlineWidth),
                    focusContrast:ratio(luminance(style.outlineColor),bg) };
            });
            assert.ok(result.contrast >= 4.5 && result.light === (colorScheme==='light'), JSON.stringify(result));
            assert.ok(result.focus >= 2 && result.focusContrast >= 3, JSON.stringify(result));
        }
    }
}

// Use the actual extension's isolated world. Offset the usable area at both
// ends and move the word to a later line of a very tall paragraph.
async function readingSpace(a) {
    const {page} = await fixture(a,'ReadingSpace');
    try {
        await page.emulateMedia({reducedMotion:'reduce'});
        for (const [width, height, zoom] of [[1000,700,1],[400,330,1],[660,500,2]]) {
            await page.setViewportSize({width,height});
            const result = await a.worker.evaluate(async zoom => {
                const [tab] = await chrome.tabs.query({url:'http://127.0.0.1:57319/ReadingSpace'});
                const [entry] = await chrome.scripting.executeScript({target:{tabId:tab.id},args:[zoom],func:zoom=>{
                    const r = window.__TTSNS.TTSReader;
                    const main = document.querySelector('main');
                    main.style.cssText = 'position:fixed;inset:0;overflow:auto';
                    main.innerHTML = '<header style="position:fixed;inset:0 0 auto;height:64px">Heading</header>' +
                        '<div style="height:900px"></div><p style="margin:0;line-height:20px;zoom:'+zoom+'">' +
                        'Wrapped line. '.repeat(180)+'<span>Word</span></p><div style="height:1200px"></div>' +
                        '<footer style="position:fixed;inset:auto 0 0;height:56px">Composer</footer>';
                    const p = main.querySelector('p'), word = p.querySelector('span');
                    const range = document.createRange();
                    range.selectNodeContents(word);
                    const position = y => (y-64)/(innerHeight-64-56);
                    main.scrollTop = 0;
                    r.scrollReadingLine(p,range);
                    const fraction = position(range.getBoundingClientRect().bottom);
                    const settled = main.scrollTop;
                    r.scrollReadingLine(p,range);
                    const jitter = main.scrollTop-settled;
                    main.scrollTop = 0;
                    r.scrollReadingLine(word);
                    const span = position(word.getBoundingClientRect().bottom);
                    main.scrollTop = 0;
                    r.scrollReadingLine(p);
                    const paragraph = position(p.getBoundingClientRect().top+20);
                    main.scrollTop = 0;
                    Object.assign(r,{continuousReadingActive:true,isPaused:false,lastSpokenElement:p,
                        currentWordRange:range,autoScrollInProgress:false,lastScrollTime:0,userInteractingUntil:Date.now()+5000});
                    Object.assign(r.CONFIG,{AUTO_SCROLL_MODE:'paragraph',AUTO_SCROLL_ENABLED:true});
                    r.followHighlightedLine();
                    const manual = main.scrollTop;
                    r.userInteractingUntil = 0;
                    r.CONFIG.AUTO_SCROLL_ENABLED = false;
                    r.followHighlightedLine();
                    const off = main.scrollTop;
                    r.CONFIG.AUTO_SCROLL_ENABLED = true;
                    r.scrollReadingLine(p,range);
                    r.followHighlightedLine();
                    const noOpTime = r.lastScrollTime;
                    main.scrollTop = 0;
                    r.followHighlightedLine();
                    const followed = main.scrollTop;
                    r.continuousReadingActive = false;
                    return {fraction,jitter,span,paragraph,manual,off,noOpTime,followed};
                }});
                return entry.result;
            }, zoom);
            for (const key of ['fraction','span','paragraph']) {
                assert.ok(Math.abs(result[key]-.73)<.015, JSON.stringify({width,height,zoom,result}));
            }
            assert.deepEqual([result.jitter,result.manual,result.off,result.noOpTime],[0,0,0,0]);
            assert.ok(result.followed > 0, 'no-op throttled next line ' + JSON.stringify({zoom,result}));
        }
        console.log('PASS nested scroll, fixed bars, 200% text zoom, short window, range/span/paragraph, reduced motion and scroll guards');
    } finally { await page.close(); }
}

async function overlayModes(a) {
    const {page}=await fixture(a,'Overlay');
    const panel=page.locator('#tts-control-panel');
    const handle=panel.locator('#tts-overlay-handle');
    const details=panel.locator('#tts-overlay-controls');
    const mode=name=>panel.getByRole('button',{name,exact:true});
    await page.setViewportSize({width:320,height:540});
    await page.evaluate(()=>document.documentElement.classList.remove('tts-overlay-hidden'));
    await page.keyboard.press('Tab');
    await copyContrast(page);
    await mode('Keep collapsed').click();
    assert(await details.isHidden());
    await page.reload();
    await page.evaluate(()=>document.documentElement.classList.remove('tts-overlay-hidden'));
    await handle.waitFor();
    await details.waitFor({state:'hidden'});
    assert.equal(await handle.textContent(),'▸');
    const collision = await a.worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({url:'http://127.0.0.1:57319/Overlay'});
        const [entry] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>{
            const r = window.__TTSNS.TTSReader;
            const panel = document.getElementById('tts-control-panel');
            const word = panel.getBoundingClientRect();
            const composer = new DOMRect(0,0,innerWidth,50);
            const original = {isChatGPTPage:r.isChatGPTPage,resolveSingleton:r.resolveSingleton,currentWordRange:r.currentWordRange};
            r.isChatGPTPage = true;
            r.resolveSingleton = () => ({getBoundingClientRect:() => composer});
            r.currentWordRange = {getClientRects:() => [word]};
            try { r.placeCompactHandle(); } finally { Object.assign(r,original); }
            const after = panel.getBoundingClientRect();
            return [word,composer].some(b => b.left < after.right && b.right > after.left &&
                b.top < after.bottom && b.bottom > after.top);
        }});
        return entry.result;
    });
    assert.equal(collision,false);
    const cdp = await a.context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const box = await handle.boundingBox();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+7,y:box.y+7}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await details.waitFor({state:'visible'});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await cdp.detach();
    await handle.press('Escape');
    await handle.press('Enter');
    assert.equal(await handle.textContent(),'▾');
    await mode('Keep open').click();
    await page.mouse.move(1,1);
    await delay(4250);
    assert(await details.isVisible());
    const speed=panel.locator('#tts-speed');
    const previous=await speed.inputValue();
    await speed.fill('3');
    assert.equal(await panel.locator('details').count(),0);
    await panel.getByRole('button',{name:'Use 1× speed'}).click();
    assert.equal(await speed.inputValue(),'1');
    assert.equal(await panel.locator('#speed-value').textContent(),'1.0');
    await speed.fill(previous);
    const rate=await speed.inputValue();
    await mode('Auto-collapse').click();
    await delay(4100);
    assert(await details.isVisible(), 'hover must suspend auto-collapse');
    await page.keyboard.press('Tab');
    await page.mouse.move(1,1);
    await delay(4100);
    assert(await details.isVisible(), 'keyboard focus must suspend auto-collapse');
    await page.keyboard.press('Escape');
    assert(await details.isHidden());
    await handle.press('Enter');
    await mode('Reset preview').click();
    assert.equal(await mode('Auto-collapse').getAttribute('aria-pressed'),'true');
    assert.equal(await panel.locator('#tts-speed').inputValue(),rate);
    await page.mouse.move(1,1);
    await details.waitFor({state:'hidden',timeout:6500});
    await handle.click();
    await mode('Keep open').click();
    await page.setViewportSize({width:1100,height:880});
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const start=await panel.locator(':scope > div').first().boundingBox();
    await page.mouse.move(start.x+18,start.y+8);
    await page.mouse.down();
    await page.mouse.move(484,150,{steps:6});
    await page.mouse.up();
    const moved=await panel.boundingBox();
    assert.ok(moved.x>400,JSON.stringify({start,moved}));
    await a.ui.waitForFunction(async () => {
        const saved = await chrome.storage.sync.get('settingsByProfile');
        return saved.settingsByProfile.local.overlayPosition?.left > 400;
    });
    await page.reload();
    await page.evaluate(()=>document.documentElement.classList.remove('tts-overlay-hidden'));
    await page.waitForFunction(()=>document.getElementById('tts-control-panel')?.getBoundingClientRect().left>400);
    await page.setViewportSize({width:320,height:540});
    await page.waitForFunction(()=>document.getElementById('tts-control-panel').getBoundingClientRect().right <= innerWidth);
    const rect=await panel.boundingBox();
    assert(rect.x>=0 && rect.x+rect.width<=320 && rect.y+rect.height<=540);
    await page.close();
    console.log('PASS overlay modes, reload, keyboard, four-second timeout, narrow viewport and scoped reset');
}

// A synthetic ChatGPT page with real content scripts and deterministic speech callbacks.
async function streamFixture(a,server=false) {
    const page=await a.context.newPage();
    const url='https://chatgpt.com/c/tts-stream-fixture-'+(streamFixture.count=(streamFixture.count||0)+1);
    const html=fs.readFileSync(path.join(__dirname,'../fixtures/chatgpt.com/2026-09-21-composing/conversation.html'),'utf8');
    await page.route('**/*',route=>route.request().url()===url ?
        route.fulfill({contentType:'text/html',body:'<!doctype html><title>Stream fixture</title><main>'+html+'</main>'}) : route.abort());
    await page.goto(url);
    const read=(action='view')=>a.worker.evaluate(async ({url,action})=>{
        const [tab]=await chrome.tabs.query({url});
        if (action==='badge') return chrome.action.getBadgeText({tabId:tab.id});
        const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},args:[action],func:action=>{
            const r=window.__TTSNS?.TTSReader;
            if (r?.channel?.health!=='online') return null;
            if (action==='setup' || action==='server') {
                r.CONFIG.AUTO_READ_NEW_MESSAGES=true;
                r.CONFIG.AUTO_READ_START_SKIP_AMOUNT=0;
                r.CONFIG.LOOP_ON_END=r.CONFIG.AUTO_READ_LOOP_CURRENT_MESSAGE=false;
                r.isServerVoiceSelected=()=>action==='server';
                if (action==='server') {
                    r.getSelectedServerVoiceId=()=>'fixture';
                    // Three seconds of silence once the three-turn phase asks for it.
                    const send=r.sendRuntimeMessageAsync.bind(r);
                    r.sendRuntimeMessageAsync=async message=>{
                        if (message.action==='serverTtsStatus') return send(message);
                        if (message.action!=='synthesizeServerTts') return {ok:true};
                        r.testAudio.push(message.text);
                        if (r.testFail && message.text==='Second sentence.') return {ok:false};
                        return {ok:true,pcmBase64:btoa('\0'.repeat(r.testPcmBytes||3200)),sampleRate:16000};
                    };
                }
                r.testPcmBytes=0;
                r.testAudio=[];
                r.testRequests=0;
                r.testMuted=false;
                // A muted tab ends an utterance normally without starting it.
                r.speechSynthesis={speaking:false,pending:false,getVoices:()=>[],
                    speak(u) {
                        r.testRequests++;
                        if (r.testMuted) {setTimeout(()=>u.onend?.(),0);return;}
                        if (this.speaking || action==='server') throw Error('overlap');
                        this.current=u; this.speaking=true;
                        r.testAudio.push(u.text); u.onstart?.();
                    },cancel(){this.speaking=false;this.current=null;}};
            }
            if (action==='end') {
                const synth=r.speechSynthesis, u=synth.current;
                synth.current=null; synth.speaking=false;
                u?.onend?.();
            }
            if (action==='follow' || action==='noloop') {
                r.CONFIG.LOOP_ON_END=action==='follow';
                if (action==='follow') {r.testAudio=[];r.testRequests=0;r.testPcmBytes=96000;}
            }
            if (action==='failServer') {
                r.testFail=true;
                r.testStarts=[];
                const original=r.scheduleServerWordHighlights;
                r.scheduleServerWordHighlights=function(text,...args) {
                    r.testStarts.push(text);
                    return original.call(this,text,...args);
                };
            }
            if (action==='recover') r.testFail=false;
            if (action==='mute') r.testMuted=true;
            if (action==='unmute') r.testMuted=false;
            if (action==='play') r.startReadingFromTop();
            return {log:r.testAudio,starts:r.testStarts,active:!!r.channel.grant,when:r.channel.when,requests:r.testRequests,
                pending:!!r.channel.pending,partial:!!r.channel.pending?.earlyId,status:r.getAuditState(),
                auto:r.CONFIG.AUTO_READ_NEW_MESSAGES,loop:r.CONFIG.LOOP_ON_END,
                cursor:r.replyStream?{index:r.replyStream.cursor.index,start:r.replyStream.cursor.start}:null};
        }});
        if (result.error) throw Error(result.error.message);
        return result.result;
    },{url,action});
    async function until(predicate) {
        let state;
        for (let i=0;i<60;i++) {
            state=await read();
            if (state && predicate(state)) return state;
            await delay(100);
        }
        throw Error('Stream fixture timed out '+JSON.stringify(state));
    }
    return {page,read,until};
}

// Real content scripts and host with deterministic streaming markup and speech callbacks.
async function streamedReply(a,server=false) {
    const {page,read,until}=await streamFixture(a,server);
    await until(()=>true);
    await read(server?'server':'setup');
    await page.locator('[data-oracle="composer"]').press('Enter');
    await page.locator('[data-oracle="composerForm"]').evaluate(form=>{
        const stop = document.createElement('button');
        stop.type='button';
        stop.setAttribute('aria-label','Stop');
        stop.id='fixture-generating';
        form.append(stop);
    });
    await page.evaluate(()=>document.querySelector('main').insertAdjacentHTML('beforeend',
        '<article data-turn-key="stream-one"><div data-content-search-unit-key="stream:0:user">Question</div>'+
        '<div data-content-search-unit-key="stream:2:assistant"><div data-markdown-text-style="assistant-message">'+
        '<p>First stable sentence. Sec</p></div></div></article>'));
    assert.deepEqual((await until(s=>s.log.length)).log,['First stable sentence.']);
    await read('end');
    await delay(450);
    assert.equal((await read()).log.length,1);
    await page.evaluate(()=>{
        const turn=document.querySelector('[data-turn-key="stream-one"]');
        const copy=turn.cloneNode(true);
        copy.querySelector('p').textContent='First stable sentence. Second sentence. Tail';
        turn.replaceWith(copy);
    });
    assert.deepEqual((await until(s=>s.log.length===2)).log,['First stable sentence.','Second sentence.']);
    await read('end');
    await page.locator('#fixture-generating').evaluate(button=>button.remove());
    await until(s=>s.log.length===3);
    await read('end');
    await until(s=>!s.active);
    await delay(1300);
    assert.deepEqual((await read()).log,['First stable sentence.','Second sentence.','Tail']);
    console.log('PASS first sentence during generation, node replacement, final tail and no repeated speech',server?'(Web Audio)':'(browser)');
    await read('follow');
    // Web Audio ends each silent sentence by itself; browser speech ends on request.
    const finish=()=>server?Promise.resolve():read('end');
    const markup=(key,text)=>'<article data-turn-key="'+key+'">'+
        '<div data-content-search-unit-key="'+key+':0:user">Q</div>'+
        '<div data-content-search-unit-key="'+key+':2:assistant"><div data-markdown-text-style="assistant-message">'+
        '<p>'+text+'</p></div></div></article>';
    const say=async (key,text,streaming=false)=>{
        await page.locator('[data-oracle="composer"]').press('Enter');
        if (streaming) await page.locator('[data-oracle="composerForm"]').evaluate(form=>{
            const b=document.createElement('button');
            b.type='button'; b.id='fixture-follow-generating';
            b.setAttribute('aria-label','Stop'); form.append(b);
        });
        await page.evaluate(html=>document.querySelector('main').insertAdjacentHTML('beforeend',html),markup(key,text));
    };
    // A re-render gives the same turn a new node while it is still generating.
    const replace=(key,text)=>page.evaluate(({key,html})=>{
        const turn=document.querySelector('[data-turn-key="'+key+'"]');
        turn.insertAdjacentHTML('afterend',html);
        turn.remove();
    },{key,html:markup(key,text)});
    const transfer=async count=>{
        const before=await until(s=>s.when==='sentence');
        assert.equal(before.log.length,count,'new speech must wait for the old sentence to finish');
        await finish();
        await until(s=>s.log.length===count+1);
    };
    await say('follow-a','Follow one.');
    await until(s=>s.log.length===1);
    await say('follow-b','Follow one.'); // same text, different reply
    await transfer(1);
    await say('follow-c','Follow three.',true);
    const yielding=await until(s=>s.when==='sentence');
    assert.equal(yielding.partial,true,'a generating reply registers before it settles');
    assert.equal(await page.locator('#fixture-follow-generating').count(),1);
    await transfer(2);
    await replace('follow-c','Follow three. Next. And a fra');
    await finish();
    assert.equal((await until(s=>s.log.length===4)).log[3],'Next.');
    assert.equal((await read()).cursor.start,13); // moves only when a sentence finishes
    await finish();
    await until(s=>s.cursor?.start===19);
    await delay(450);
    const held=await read();
    assert.equal(held.log.length,4,'an unfinished fragment waits for generation to end');
    await read('noloop');
    await page.locator('#fixture-follow-generating').evaluate(b=>b.remove());
    assert.equal((await until(s=>s.log.length===5)).log[4],'And a fra');
    await finish();
    assert.equal((await until(s=>!s.active)).cursor,null);
    await delay(1300);
    assert.deepEqual((await read()).log,['Follow one','Follow one','Follow three','Next.','And a fra']);
    console.log('PASS same-tab A -> B -> C, identical replies, early handoff while generating, node replacement and no extra loops',server?'(Web Audio)':'(browser)');
    await page.close();
}

// A failed stream must release its grant and keep the exact sentence for another profile's Resume.
async function failedServerReply(a,b) {
    const {page,read,until}=await streamFixture(a,true);
    await until(()=>true);
    await read('server');
    await read('failServer');
    await page.locator('[data-oracle="composer"]').press('Enter');
    await page.locator('[data-oracle="composerForm"]').evaluate(form=>{
        const button=document.createElement('button');
        button.type='button'; button.id='server-generating';
        button.setAttribute('aria-label','Stop'); form.append(button);
    });
    await page.evaluate(()=>document.querySelector('main').insertAdjacentHTML('beforeend',
        '<article data-turn-key="failed-server"><div data-content-search-unit-key="failed-server:0:user">Q</div>'+
        '<div data-content-search-unit-key="failed-server:2:assistant"><div data-markdown-text-style="assistant-message">'+
        '<p>First sentence. Second sentence. Last</p></div></div></article>'));
    const failed=await until(s=>s.log.length>=2 && !s.active);
    assert.deepEqual(failed.starts,['First sentence.']);
    await page.locator('#server-generating').evaluate(button=>button.remove());
    await delay(800);
    assert.deepEqual((await read()).log,['First sentence.','Second sentence.']);
    const entry=b.ui.locator('#ttsp li').filter({hasText:'Stream fixture'});
    await entry.getByText(/Server speech failed/).waitFor();
    const retry=()=>entry.getByText('Resume',{exact:true}).click();
    await retry();
    await until(s=>s.log.length===3 && !s.active);
    await retry(); // too early
    await delay(350);
    assert.equal((await read()).log.length,3);
    await delay(800);
    await retry();
    await until(s=>s.log.length===4 && !s.active);
    assert.equal(await read('badge'),'TTS!');
    await read('recover');
    await delay(2100);
    await retry();
    const recovered=await until(s=>s.starts.length>=3 && !s.active);
    assert.deepEqual(recovered.starts,['First sentence.','Second sentence.','Last']);
    assert.deepEqual(recovered.log,['First sentence.',...Array(4).fill('Second sentence.'),'Last']);
    assert.equal(await read('badge'),'');
    await page.close();
    console.log('PASS failed Web Audio sentence stays stopped until cross-profile Resume at its offset');
}

// Chromium ends every utterance normally, without a start, in a tab the user muted.
async function mutedTab(a) {
    const {page,read,until}=await streamFixture(a);
    await until(()=>true);
    await read('setup');
    await page.locator('[data-oracle="composer"]').press('Enter');
    await page.locator('[data-oracle="composerForm"]').evaluate(form=>{
        const b=document.createElement('button');
        b.type='button'; b.id='fixture-muted-generating';
        b.setAttribute('aria-label','Stop'); form.append(b);
    });
    await read('mute');
    await page.evaluate(()=>document.querySelector('main').insertAdjacentHTML('beforeend',
        '<article data-turn-key="mute-a"><div data-content-search-unit-key="mute-a:0:user">Q</div>'+
        '<div data-content-search-unit-key="mute-a:2:assistant"><div data-markdown-text-style="assistant-message">'+
        '<p>Muted one. Muted two.</p></div></div></article>'));
    assert.equal((await until(s=>s.requests===1)).log.length,0);
    const stopped=await until(s=>!s.active);
    assert.equal(stopped.requests,1,'the sentence that never started is not advanced past');
    assert.match(await page.locator('#tts-notification-popup').innerText(),/muted/i);
    await delay(600);
    assert.equal((await read()).requests,1,'a muted tab is not retried');
    await page.locator('#fixture-muted-generating').evaluate(b=>b.remove());
    await read('unmute');
    await read('play');
    assert.equal((await until(s=>s.log.length===1)).log[0],'Muted one.'); // resumes as a stream
    await read('end');
    assert.equal((await until(s=>s.log.length===2)).log[1],'Muted two');
    await read('end');
    await until(s=>!s.active);
    console.log('PASS a muted tab stops at the unheard sentence, says why and reads it after unmute');
    await page.close();
}

async function completion(a,b) {
    const page=await a.context.newPage();
    const url='https://chatgpt.com/c/tts-synthetic';
    const html=fs.readFileSync(path.join(__dirname,'../fixtures/chatgpt.com/2026-09-21-composing/conversation.html'),'utf8');
    const answer='<article data-turn-key="synthetic-turn"><div data-content-search-unit-key="synthetic:0:user">Question</div>'+
        '<div data-content-search-unit-key="synthetic:2:assistant"><div data-markdown-text-style="assistant-message">'+
        '<p>Some new words belong to this synthetic reply.</p></div></div></article>';
    let complete=false;
    await page.route('**/*',route=>route.request().url()===url ?
        route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic conversation</title><main>'+
            html+(complete?answer:'')+'</main>'}) :
        route.abort());
    await page.goto(url);
    const list=b.ui.locator('#ttsp li').filter({hasText:'Synthetic conversation'});
    await page.locator('[data-oracle="composer"]').evaluate(node=>node.textContent='Test question');
    await delay(1300);
    assert.equal(await list.count(),0,'history should not announce');
    await page.locator('[data-oracle="composer"]').press('Enter');
    await page.evaluate(answer=>document.querySelector('main').insertAdjacentHTML('beforeend',answer),answer);
    complete=true;
    await list.waitFor();
    assert.match(await list.textContent(),/unread/);
    await page.reload();
    await delay(2300);
    assert.equal(await list.count(),1);
    assert.doesNotMatch(await list.textContent(),/offline/);
    await list.getByText('Dismiss',{exact:true}).click();
    await list.waitFor({state:'detached'});
    await page.close();
    console.log('PASS synthetic ChatGPT detection with Auto-read off, history suppression, reload binding and dismiss');
}
async function serviceWorkerRestart(a,b) {
    // A stopped worker can leave Playwright with a permanently stale handle.
    // Run the tab probes from the surviving extension page and compare a
    // per-global ID from the disposable worker across the real CDP stop.
    const source=await fixture({...a,worker:a.ui},'Restart');
    const identity=()=>a.ui.evaluate(()=>chrome.runtime.sendMessage({action:'testWorkerId'}));
    const session=await a.context.newCDPSession(a.ui);
    const url=a.worker.url();
    let version;
    session.on('ServiceWorker.workerVersionUpdated',({versions})=>{
        const running=versions.find(v=>v.scriptURL===url && v.runningStatus==='running');
        if (running) version=running.versionId;
    });
    await session.send('ServiceWorker.enable');
    await source.run('play');
    await source.until(s=>s.speaking);
    for (let n=0;n<25 && !version;n++) await delay(100);
    assert.ok(version,'Expected the test extension worker');
    const before = await identity();
    assert.match(before,/^[a-f0-9-]{36}$/);
    await session.send('ServiceWorker.stopWorker',{versionId:version});
    const entry=b.ui.locator('#ttsp li').filter({hasText:'Fixture Restart'});
    await entry.getByText('Resume',{exact:true}).waitFor({timeout:15000});
    const after = await identity();
    assert.match(after,/^[a-f0-9-]{36}$/);
    assert.notEqual(after,before);
    await session.detach();
    await source.until(s=>s.health==='online' && !s.speaking);
    await entry.getByText('Resume',{exact:true}).click();
    await source.until(s=>s.speaking && s.log.length===2);
    await b.ui.locator('#ttsp').getByText('Stop',{exact:true}).click();
    await source.until(s=>!s.speaking);
    console.log('PASS Edge MV3 worker termination, owner cancellation, reconnect and manual resume');
}
async function verifyDiagnostics(a, profile) {
    await a.ui.getByText('Playback diagnostics',{exact:true}).waitFor();
    const download = async () => {
        const next=a.ui.waitForEvent('download');
        await a.ui.getByText('Download events',{exact:true}).click();
        const file=await next;
        assert.equal(file.suggestedFilename(),'tts-playback-events.json');
        return JSON.parse(fs.readFileSync(await file.path(),'utf8'));
    };
    const rows=await download();
    assert.ok(rows.length>0 && rows.length<=100);
    for (const op of ['grant','yield','start','cancel','stopped']) assert.ok(rows.some(r=>r.op===op),op);
    for (const row of rows) {
        assert.deepEqual(Object.keys(row).sort(),['backend','kind','op','profile','tab','token','ts']);
        if (row.profile) assert.match(row.profile,/^p\d+$/);
        if (row.token) assert.match(row.token,/^g\d+$/);
        if (row.tab) assert.match(row.tab,/^t\d+$/);
    }
    const serialized=JSON.stringify(rows);
    assert.ok(!serialized.includes(profile));
    assert.doesNotMatch(serialized,/Alpha|Beta|Fixture|127\.0\.0\.1|synthetic|chatgpt\.com|sampleReply|First complete/i);
    await a.ui.getByText('Clear events',{exact:true}).click();
    assert.deepEqual(await download(),[]);
    console.log('PASS scoped playback diagnostic download, anonymous labels and clear');
}
async function delayedReverts(a) {
    const page = await a.context.newPage();
    try {
        await page.evaluate(()=>{window.__TTSNS={TTSReader:{},helpers:{}};});
        for (const name of ['60-highlight','65-prewrap']) {
            await page.addScriptTag({path:path.join(__dirname,'../edge-extension/modules/'+name+'.js')});
        }
        const result = await page.evaluate(()=>{
            const r=window.__TTSNS.TTSReader, idle=new Map();
            let next=0, clicks=0, peak=0;
            window.requestIdleCallback=fn=>{idle.set(++next,fn);return next;};
            window.cancelIdleCallback=id=>idle.delete(id);
            Object.assign(r,{CONFIG:{},pendingReverts:[],prewrappedParagraphs:new Map(),
                processedParagraph:r.createEmptyProcessedParagraph(),cleanTextForTTS:text=>text});
            for(let i=0;i<1000;i++) {
                const p=document.createElement('p');
                p.innerHTML='Text <a>linked word</a>';
                document.body.append(p);
                p.querySelector('a').addEventListener('click',()=>clicks++);
                r.processedParagraph=r.buildSpanWordHighlightData(p);
                r.deferProcessedParagraphRevert();
                peak=Math.max(peak,r.pendingReverts.length);
            }
            const last=document.body.lastElementChild;
            last.querySelector('a span').textContent='changed';
            r.processedParagraph=r.buildSpanWordHighlightData(last);
            r.flushPendingReverts();
            const retained=r.processedParagraph.wordSpans.every(span=>span.isConnected);
            r.clearHighlights=()=>{};
            r.revertParagraph();
            for(const a of document.querySelectorAll('a')) a.click();
            return {peak,retained,clicks,text:last.textContent,left:r.pendingReverts.length,
                idle:idle.size,wrapped:document.querySelectorAll('[data-tts-word]').length};
        });
        assert.deepEqual(result,{peak:50,retained:true,clicks:1000,text:'Text changed word',left:0,idle:0,wrapped:0});
        console.log('PASS 1000 deferred reversions, text edits, active highlight and live link listeners');
    } finally { await page.close(); }
}

async function suspendedLookahead(a) {
    const page = await a.context.newPage();
    try {
        await page.evaluate(()=>{window.__TTSNS={TTSReader:{},helpers:{}};});
        for (const name of ['35-server-tts','70-auto-read']) {
            await page.addScriptTag({path:path.join(__dirname,'../edge-extension/modules/'+name+'.js')});
        }
        for (const cancel of [false,true]) {
            const result = await page.evaluate(async cancel=>{
                const r=window.__TTSNS.TTSReader;
                const ctx=new AudioContext();
                const analyser=ctx.createAnalyser(), mute=ctx.createGain();
                mute.gain.value=0;
                analyser.connect(mute).connect(ctx.destination);
                const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
                const state={sentences:[{text:'A',startOffset:0},{text:'B',startOffset:2}],
                    playbackSessionId:1,paragraphIndex:0};
                const noop=()=>{};
                let completions=0;
                Object.assign(r,{CONFIG:{},serverAudioContext:ctx,serverAudioGainNode:analyser,
                    getSelectedServerVoiceId:()=>'',getSafeServerSpeed:()=>1,serverPlaybackState:state,
                    serverPreparedAudioElements:new Map(),playbackSessionId:1,continuousReadingActive:true,
                    updateDiagnosticsPanel:noop,logPlaybackGuardEvent:noop,scheduleServerWordHighlights:noop,
                    ensureServerAudioGraph:()=>ctx,
                    async getOrPrepareServerSentenceAudioElement(_,i) {
                        const audioBuffer=ctx.createBuffer(1,Math.round(ctx.sampleRate*0.3),ctx.sampleRate);
                        audioBuffer.getChannelData(0).fill(i===0 ? 0.25 : 0.5);
                        return {audioBuffer,payload:{}};
                    },
                    onServerParagraphComplete(){completions++;}
                });
                try {
                    await r.playServerSentence(state,0);
                    await wait(40);
                    await r.pauseServerAudioPlayback();
                    const before=ctx.currentTime, queued=!!r.scheduledNextSource;
                    if(cancel) r.cancelScheduledNext();
                    await wait(700);
                    const frozen=ctx.currentTime===before;
                    await r.resumeServerAudioPlayback();
                    const heard=[], samples=new Float32Array(analyser.fftSize);
                    for(let i=0; i<100 && !completions; i++) {
                        await wait(20);
                        analyser.getFloatTimeDomainData(samples);
                        const level=Math.max(...samples);
                        if(level && level!==heard.at(-1)) heard.push(level);
                    }
                    return {queued,frozen,heard,completions};
                } finally { await ctx.close(); }
            },cancel);
            assert.deepEqual(result,{queued:true,frozen:true,heard:[0.25,0.5],completions:1});
        }
        console.log('PASS suspended Web Audio clock, scheduled and reactive playback with muted output');
    } finally { await page.close(); }
}

async function popupRecovery(a) {
    const {page,run} = await fixture(a,'PopupStatus');
    const popup = await a.context.newPage();
    popup.on('pageerror',e=>errors.push(e.message));
    await page.bringToFront();
    await run('status','off');
    await popup.goto(new URL('popup.html',a.worker.url()).href);
    const hint = popup.locator('#tabReadingStatus');
    await hint.getByText(/Auto-read is off/).waitFor();
    await run('status','waiting');
    await hint.getByText(/stable sentence/).waitFor();
    await run('status','failed');
    await hint.getByText(/Server speech stopped/).waitFor();
    assert.ok(await popup.locator('#pauseBtn').isEnabled());
    assert.equal(await popup.locator('#pauseBtn').textContent(),'Retry sentence');
    await popup.close();
    await page.close();
    console.log('PASS active tab popup reports Auto-read off, waiting for text and explicit failed sentence retry');
}

async function otherWebsite({context,worker,ui}) {
    const page = await context.newPage();
    const url = 'https://reader.example/demo';
    await page.route('**/*', route => route.request().url() === url
        ? route.fulfill({contentType:'text/html', body:'<main><p>Reading on an enabled website.</p></main>'})
        : route.abort());
    try {
        await ui.selectOption('#settingsProfile','other');
        await ui.waitForFunction(()=>document.getElementById('saveBtn').textContent==='Saved');
        assert.equal(await ui.locator('#globalPasteEnabled').isChecked(),false);
        await ui.fill('#textReplacements','CPU => central processor');
        await ui.waitForFunction(()=>document.getElementById('saveBtn').textContent==='Saved');
        await page.goto(url);
        await page.locator('#tts-control-panel').waitFor({state:'attached'});
        const inspect = () => worker.evaluate(async url => {
            const [tab] = await chrome.tabs.query({url});
            const [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>{
                const r = window.__TTSNS.TTSReader;
                return [r.settingsProfile,r.isChatGPTPage,r.CONFIG.GLOBAL_PASTE_ENABLED,r.channel?.health,
                    r.prepareSpeech('CPU test',r.CONFIG.TEXT_REPLACEMENTS).text];
            }});
            return frame.result;
        },url);
        for (let i=0;i<45 && (await inspect())[3]!=='online';++i) await delay(100);
        assert.deepEqual(await inspect(),['other',false,false,'online','central processor test']);
        await ui.selectOption('#settingsProfile','local');
        await ui.waitForFunction(()=>document.getElementById('saveBtn').textContent==='Saved');
        assert.equal(await ui.inputValue('#textReplacements'),'');
        await ui.selectOption('#settingsProfile','other');
        await ui.waitForFunction(()=>document.getElementById('saveBtn').textContent==='Saved');
        assert.equal(await ui.inputValue('#textReplacements'),'CPU => central processor');
        console.log('PASS extra manifest site connects with isolated manual reading defaults');
    } finally {
        await page.close();
        await ui.selectOption('#settingsProfile','chatgpt');
        await ui.waitForFunction(()=>document.getElementById('saveBtn').textContent==='Saved');
    }
}

async function optionsNavigation(a) {
    const {ui,context,worker} = a;
    const viewport = ui.viewportSize();
    const snap = async name => {
        if (process.env.TTS_SCREENSHOTS) {
            await ui.screenshot({path:path.join(process.env.TTS_SCREENSHOTS,name+'.png')});
        }
    };
    const loaded = () => ui.waitForFunction(()=>document.getElementById('saveBtn').textContent==='Saved');
    const search = ui.locator('#settingsSearch');
    const {page} = await fixture(a,'Appearance');
    const popup = await context.newPage();
    popup.on('pageerror',e=>errors.push(e.message));
    await popup.goto(new URL('popup.html',worker.url()).href);
    await popup.locator('#searchOptionsBtn').waitFor();
    await ui.bringToFront();
    const theme = async (view, selector, value) => view.waitForFunction(([selector,value]) => {
        const node = document.querySelector(selector);
        return node && getComputedStyle(node).colorScheme === value;
    }, [selector,value]);
    const setScheme = async value => {
        for (const view of [ui,popup,page]) await view.emulateMedia({colorScheme:value,reducedMotion:'reduce'});
    };
    const checkScheme = async value => {
        await theme(ui,'html',value);
        await theme(popup,'html',value);
        await theme(page,'#tts-control-panel',value);
        const isLight = await page.locator('#tts-copy-transcript-btn').evaluate(el =>
            Number(getComputedStyle(el).backgroundColor.match(/\d+/)[0])>128);
        assert.equal(isLight,value==='light');
    };
    await loaded();
    await ui.setViewportSize({width:1440,height:940});
    await setScheme('light');
    await checkScheme('light');
    await snap('settings-light');
    const links = ui.locator('#toc a');
    assert.equal(await links.count(),10);
    const anchors = await links.evaluateAll(items => items.map(item => item.hash));
    const heading = async hash => ui.waitForFunction(hash => {
        const header = document.querySelector('.page-header').getBoundingClientRect();
        const box = document.querySelector(hash+' h2').getBoundingClientRect();
        return box.top >= header.bottom && box.bottom < innerHeight &&
            document.querySelector('#toc a[aria-current="location"]')?.hash === hash;
    }, hash);
    for (const hash of anchors) {
        await ui.locator('#toc a[href="'+hash+'"]').click();
        await heading(hash);
        assert.equal(await ui.locator('section.card:visible').count(),10);
    }
    for (const hash of anchors.slice().reverse()) {
        await ui.evaluate(hash => document.querySelector(hash).scrollIntoView(),hash);
        await heading(hash);
    }
    await setScheme('dark');
    await checkScheme('dark');
    await ui.click('[data-theme="light"]');
    await checkScheme('light');
    await ui.click('[data-theme="dark"]');
    await setScheme('light');
    await checkScheme('dark');
    await ui.reload();
    await loaded();
    await checkScheme('dark');
    await snap('settings-dark');
    for (const [term,id] of [['loop','loopWaitMs'],['keyboard','hotkeySpeedUp'],['scroll','scrollThrottleMs'],
                               ['speed','speechRate'],['chime','ttsp-alert']]) {
        await search.fill(term);
        await ui.locator('#'+id).waitFor({state:'visible'});
    }
    await search.fill('Kokoro');
    for (const id of ['#ttsPreset','#ttsUrl','#ttsTest','#ttsSave']) assert(await ui.locator(id).isVisible());
    await search.fill('not-a-setting-zz');
    await ui.locator('#noResults button').click();
    assert(await search.evaluate(el => el === document.activeElement));
    assert.equal(await ui.locator('details').count(),0);
    assert.equal(await ui.locator('#ttsp-alert').isVisible(),true);
    await ui.locator('#speechRate').focus();
    await ui.keyboard.press('Control+f');
    assert(await search.evaluate(el => el === document.activeElement));
    await search.fill('speed');
    await search.press('Escape');
    assert.equal(await search.inputValue(),'');
    assert.equal(await ui.locator('section.card:visible').count(),10);
    await ui.click('[data-theme="system"]');
    await checkScheme('light');
    const toggle = ui.locator('#readReferences');
    const original = await toggle.isChecked();
    await ui.locator('label[for=readReferences] span').click();
    await loaded();
    assert.equal(await toggle.isChecked(), !original);
    await ui.reload();
    await loaded();
    assert.equal(await toggle.isChecked(), !original);
    await ui.locator('label[for=readReferences] span').click();
    await loaded();
    await ui.selectOption('#settingsProfile','local');
    await loaded();
    await ui.selectOption('#overlayMode','closed');
    await page.locator('#tts-overlay-controls').waitFor({state:'hidden'});
    await ui.selectOption('#overlayMode','open');
    await page.waitForFunction(()=>!document.getElementById('tts-overlay-controls').hidden);
    await ui.selectOption('#overlayMode','auto');
    await ui.selectOption('#settingsProfile','chatgpt');
    await loaded();
    await ui.evaluate(()=>window.scrollTo(0,0));
    await ui.setViewportSize({width:320,height:740});
    const fits = () => ui.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert.ok(await fits(),'320px overflow');
    await snap('settings-narrow');
    await ui.selectOption('#jumpSection','#audio');
    await heading('#audio');
    await search.fill('chime');
    assert.ok(await fits());
    await search.press('Escape');
    await ui.setViewportSize({width:1280,height:900});
    // Request actual browser zoom. Extension pages may disallow it, so
    // verify the measured CSS width before reporting a zoom pass.
    const zoom = factor => ui.evaluate(async factor => {
        const tab = await chrome.tabs.getCurrent();
        try {
            await chrome.tabs.setZoom(tab.id,factor);
            return await chrome.tabs.getZoom(tab.id);
        } catch { return null; }
    },factor);
    const factor = await zoom(2);
    if (factor === 2) {
        await ui.waitForFunction(()=>innerWidth<=650);
        console.log('PASS Edge tab zoom 200%');
    } else {
        await ui.setViewportSize({width:640,height:450});
        console.log('CHECK 200% equivalent CSS viewport, extension tab zoom unavailable');
    }
    assert.ok(await fits(),'200% overflow');
    await snap('settings-zoom');
    await zoom(1);
    await ui.setViewportSize(viewport);
    const opened = context.waitForEvent('page');
    await popup.bringToFront();
    await popup.click('#searchOptionsBtn');
    const destination = await opened;
    await destination.waitForURL('**/options.html#search');
    await destination.waitForFunction(()=>document.activeElement?.id==='settingsSearch');
    await destination.getByText('Connected across profiles',{exact:true}).waitFor();
    await destination.close();
    await popup.close();
    await page.close();
    await ui.reload();
    await loaded();
    console.log('PASS Options navigation, search, labels, profiles, themes, popup shortcut and live overlay');
}

async function profileWrites() {
    const profileDir = path.join(root,'settings-check');
    const a = await open('prod','options.html',undefined,profileDir);
    const {ui} = a;
    const edit = value => ui.locator('#speechRate').evaluate((el, rate) => {
        el.value = rate;
        el.dispatchEvent(new Event('input'));
    }, value);
    const status = text => ui.waitForFunction(value =>
        document.querySelector('#saveBtn').textContent.includes(value), text);
    await status('Saved');
    // Fail a real sync.set in the service worker with an oversized item.
    await a.worker.evaluate(() => {
        const set = chrome.storage.sync.set.bind(chrome.storage.sync);
        chrome.storage.sync.set = (items, cb) => {
            chrome.storage.sync.set = set;
            set({tooLarge:'x'.repeat(16384)}, cb);
        };
    });
    await edit('2.7');
    await status('Save failed');
    await ui.selectOption('#settingsProfile','local');
    await ui.selectOption('#settingsProfile','chatgpt');
    await status('Save failed');
    await ui.waitForFunction(() => document.querySelector('#speechRate').value === '2.7');
    await ui.click('#saveBtn');
    await status('Saved');
    await ui.selectOption('#settingsProfile','local');
    await status('Saved');
    await edit('1.9');
    await status('Saved');
    await a.context.close();
    const b = await open('prod','options.html',undefined,profileDir);
    const data = await b.worker.evaluate(() => chrome.storage.sync.get('settingsByProfile'));
    assert.equal(data.settingsByProfile.local.speechRate,1.9);
    assert.equal(data.settingsByProfile.chatgpt.speechRate,2.7);
    await b.context.close();
    console.log('PASS Edge sync quota rejection, retained draft, retry and separate profiles after browser restart');
}

async function main() {
    prepare();
    if (process.env.TTS_PASTE_ONLY) return pasteBootstrap(await open('prod','options.html'));
    await profileWrites();
    if (process.env.TTS_SETTINGS_ONLY) return;
    const a=await open('prod','options.html');
    const b=await open('dev','popup.html');
    assert.notEqual(a.id,b.id);
    await a.ui.goto('about:blank');
    await b.ui.goto('about:blank');
    registered=true;
    install('-ExtensionId',a.id,'-Browser','Both');
    for (const {ui,worker} of [a,b]) {
        if (ui===b.ui) {
            install('-ExtensionId',b.id);
            install('-ExtensionId',b.id);
            const origins=()=>JSON.parse(fs.readFileSync(path.join(host,'Edge.json'),'utf8')).allowed_origins;
            assert.deepEqual(origins().sort(),[a.id,b.id].sort().map(x=>'chrome-extension://'+x+'/'));
            install('-Browser','Chrome','-Uninstall');
            assert.ok(!fs.existsSync(path.join(host,'Chrome.json')) && origins().length === 2);
        }
        await ui.goto(new URL(ui===a.ui?'options.html':'popup.html',worker.url()).href);
        await ui.getByText('Connected across profiles',{exact:true}).waitFor();
        assert.equal(await ui.locator('#ttsp-alert').inputValue(),'chime');
        assert.equal(await ui.locator('#ttsp-mode').inputValue(),'continue');
    }
    console.log('PASS Edge host registration, merge, scoped uninstall, two profiles and defaults');
    if (process.env.TTS_WORKER_TEST==='only') return serviceWorkerRestart(a,b);
    if (!process.env.TTS_OVERLAY_ONLY && !process.env.TTS_STREAM_ONLY) {
        await popupRecovery(a);
        await otherWebsite(a);
        await optionsNavigation(a);
        assert.deepEqual(errors,[]);
        if (process.env.TTS_OPTIONS_ONLY) return;
    }
    if (process.env.TTS_OVERLAY_ONLY) {
        await readingSpace(a);
        await overlayModes(a);
        assert.deepEqual(errors,[]);
        return;
    }
    await delayedReverts(a);
    await suspendedLookahead(a);
    await failedServerReply(a,b);
    if (process.env.TTS_STREAM_ONLY) {
        await streamedReply(a);
        await mutedTab(a);
        return await streamedReply(a,true);
    }
    await overlayModes(a);
    await readingSpace(a);
    await pasteBootstrap(a);
    await completion(a,b);
    await streamedReply(a);
    await mutedTab(a);
    await streamedReply(a,true);
    const x=await fixture(a,'Alpha'), y=await fixture(b,'Beta');
    assert.notEqual((await x.run()).profile,(await y.run()).profile);
    if (process.env.TTS_CHROME_PATH) {
        install('-Browser','Chrome','-ExtensionId',a.id);
        const chrome=await open('prod','options.html',process.env.TTS_CHROME_PATH);
        await chrome.ui.getByText('Connected across profiles',{exact:true}).waitFor();
        const other=await fixture(chrome,'Chrome');
        await other.run('play');
        await other.until(s=>s.speaking);
        await a.ui.locator('#ttsp li').filter({hasText:'Fixture Chrome'}).waitFor();
        await x.run('play');
        await x.until(s=>s.speaking);
        assert.equal((await other.run()).speaking,false);
        await chrome.ui.locator('#ttsp').getByText('Stop',{exact:true}).click();
        await x.until(s=>!s.speaking);
        await x.run('setup');
        console.log('PASS Chrome for Testing '+chrome.version+' to Edge '+a.version+' handoff and shared stop');
    }
    await a.worker.evaluate(()=>{globalThis.dropOneGrant=true;});
    await x.run('play');
    const start=await x.until(s=>s.speaking);
    assert.equal(await a.worker.evaluate(()=>globalThis.dropOneGrant),false);
    assert.equal(start.log.length,1);
    console.log('PASS reconnect after losing the first grant before delivery');
    assert.equal(start.log[0],'First complete sentence.');
    await y.until(s=>s.busy && !s.kind);
    await y.run('notify','sampleReply1');
    await x.until(s=>s.when==='sentence');
    assert.equal((await y.run()).speaking,false);
    await x.run('end');
    await x.until(s=>s.log.length===2 && s.speaking);
    await b.ui.locator('#ttsp li').filter({hasText:'Fixture Beta'}).waitFor();
    assert.match((await x.run()).log[1],/Another sentence/);
    await y.run('play');
    await y.until(s=>s.speaking);
    assert.equal((await x.run('late')).speaking,false);
    await b.ui.locator('#ttsp li').filter({hasText:'Fixture Alpha'}).getByText('Resume',{exact:true}).click();
    await x.until(s=>s.speaking);
    assert.equal((await y.run()).speaking,false);
    const z=await fixture(a,'Gamma');
    await z.run('play');
    await z.until(s=>s.speaking);
    assert.equal((await x.run()).speaking,false);
    await b.ui.locator('#ttsp').getByText('Stop',{exact:true}).click();
    await z.until(s=>!s.speaking);
    await y.page.locator('p').first().click();
    await y.run('server');
    await y.until(s=>s.graph==='running');
    await x.run('play');
    await x.until(s=>s.speaking);
    assert.equal((await y.run()).graph,'closed');
    await b.ui.locator('#ttsp').getByText('Stop',{exact:true}).click();
    await x.until(s=>!s.speaking);
    console.log('PASS Web Audio source closed before replacement browser speech');
    await a.ui.getByText('Playback & notifications',{exact:true}).waitFor();
    await verifyDiagnostics(a,(await x.run()).profile);
    await a.ui.locator('#ttsp-mode').selectOption('queue');
    await a.ui.locator('#ttsp-alert').selectOption('preview');
    await a.ui.locator('#ttsp-words').fill('34');
    await a.ui.locator('#ttsp-quiet').check();
    await a.ui.locator('#ttsp-from').fill('21:15');
    await a.ui.locator('#ttsp-until').fill('06:30');
    // Let the last field autosave while it still has focus.
    await b.ui.waitForFunction(()=>document.getElementById('ttsp-until').value==='06:30');
    await b.ui.waitForFunction(()=>document.getElementById('ttsp-mode').value==='queue');
    await b.ui.reload();
    await b.ui.waitForFunction(()=>document.getElementById('ttsp-words').value==='34');
    assert.equal(await b.ui.locator('#ttsp-alert').inputValue(),'preview');
    assert.equal(await b.ui.locator('#ttsp-quiet').isChecked(),true);
    assert.equal(await b.ui.locator('#ttsp-from').inputValue(),'21:15');
    assert.equal(await b.ui.locator('#ttsp-until').inputValue(),'06:30');
    await a.ui.locator('#ttsp-quiet').uncheck();
    await b.ui.waitForFunction(()=>!document.getElementById('ttsp-quiet').checked);
    const independent=a.ui.getByLabel('Independent mode for this profile');
    await independent.check();
    await a.ui.getByText('Independent playback',{exact:true}).waitFor();
    await b.ui.getByText('Connected across profiles',{exact:true}).waitFor();
    await independent.uncheck();
    await a.ui.getByText('Connected across profiles',{exact:true}).waitFor();
    console.log('PASS settings autosave across profiles and reload, profile-local opt-out');
    if (process.env.TTS_NATIVE_VOICE_TEST==='1') {
        await x.page.locator('p').first().click();
        await y.page.locator('p').first().click();
        await x.run('voice',0.7);
        await x.until(s=>s.log.includes('start') && s.speaking);
        await y.run('voice',2);
        await y.until(s=>s.log.includes('start'));
        assert.equal((await x.run()).speaking,false);
        await y.until(s=>s.log.includes('end') && !s.kind && !s.speaking);
        assert.equal((await x.run()).log.filter(s=>s==='start').length,1);
        console.log('PASS local Web Speech voices, silent transfer and natural completion');
    }
    if (process.env.TTS_WORKER_TEST==='1') await serviceWorkerRestart(a,b);
    assert.deepEqual(errors,[]);
    console.log('PASS shared list, chime handoff, manual priority, stale callback, resume, same-profile tabs and global stop');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
    await Promise.all(contexts.map(c=>c.close()));
    await delay(2500);
    if (registered) {
        install('-Uninstall','-Browser','Both');
        install('-Uninstall','-Browser','Both');
        assert.ok(!fs.existsSync(path.join(host,'TtsHost.exe')));
    }
    fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:300});
});
