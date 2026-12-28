// MV3 service worker. Tabs never receive native messaging access or choose their address.
import {recordSpeechEvent, speechEvents, clearSpeechEvents} from './speech-events.js';
const HOST = 'com.chatgptttsreader.coordinator';
const pages = new Map(), panels = new Set();
let native, profile, independent, health = 'Connecting', state, epoch, seq = 0;
let retry, attempts = 0, changingMode = false;
const initialized = chrome.storage.local.get(['readerProfileId','independentSpeech']).then(async saved => {
    profile = saved.readerProfileId || crypto.randomUUID();
    independent = !!saved.independentSpeech;
    if (!saved.readerProfileId) await chrome.storage.local.set({ readerProfileId: profile });
});

function post(port, data) {
    try { port.postMessage(data); } catch { /* disconnect handler owns cleanup */ }
}
function status() {
    const info = {op:'state', health, profile, independent, state};
    for (const panel of panels) post(panel, info);
    // Content scripts only need their own opaque references, never titles from other chats.
    const own = state?.items.filter(i=>i.profile===profile).map(({id,profile,online})=>({id,profile,online}));
    for (const {port} of pages.values()) post(port, {...info,state:state && {
        paused:state.paused,active:!!state.active,blocked:!!state.blocked,items:own
    }});
}
function send(message) {
    if (!native || !epoch) return;
    const command = ['play','pause','resume','stop','skip','dismiss','focus','settings','confirmSilent'].includes(message.op);
    post(native, {...message, v:1, request:command ? crypto.randomUUID() : undefined});
}
function register(page) {
    send({op:'online', tab:page.tab, doc:page.doc});
    post(page.port, {op:'sync',profile});
}
function lost(reason) {
    const prior = native;
    if (epoch) recordSpeechEvent('disconnected',{profile});
    for (const page of pages.values()) {
        page.grant = null;
        page.summaryToken = null;
    }
    native = epoch = state = null;
    prior?.disconnect();
    health = reason;
    status();
    clearTimeout(retry);
    if (!independent && (pages.size || panels.size) && attempts < 7) {
        retry = setTimeout(connect, Math.min(30000, 500 * 2 ** attempts++) + Math.random()*500);
    }
}
function connect() {
    if (native || independent || !profile || !(pages.size || panels.size)) return;
    try { native = chrome.runtime.connectNative(HOST); }
    catch { return lost('Native messaging unavailable'); }
    const bridge = native;
    bridge.onDisconnect.addListener(() => {
        const message = chrome.runtime.lastError?.message || '';
        if (bridge !== native) return;
        lost(/not found/i.test(message) ? 'Install the Windows helper' :
            /forbidden|denied|policy/i.test(message) ? 'Host access denied' : 'Disconnected');
    });
    bridge.onMessage.addListener(m => {
        if (bridge !== native) return;
        if (m.op === 'duplicate') return lost('Duplicate profile identifier');
        if (m.v !== 1 || !m.epoch || (epoch && epoch !== m.epoch)) return lost('Update the helper');
        if (epoch && m.seq <= seq) return;
        const first = !epoch;
        epoch = m.epoch;
        seq = m.seq;
        if (m.op === 'state') {
            if (first) recordSpeechEvent('connected',{profile});
            const before = new Map(state?.items.map(i=>[i.id,i.status]));
            for (const item of m.state.items) {
                if (['queued','interrupted'].includes(item.status) && before.get(item.id)!==item.status) {
                    recordSpeechEvent(item.status,item);
                }
            }
            health = 'online';
            attempts = 0;
            state = m.state;
            status();
            if (first) for (const page of pages.values()) register(page);
            return;
        }
        if (m.op === 'alreadySeen' || m.op === 'renewed') {
            const source = pages.get(m.tab);
            if (source && source.doc === m.doc) {
                recordSpeechEvent(m.op==='renewed'?'heartbeat':'duplicate',{profile,tab:m.tab},m);
                post(source.port,m);
            }
            return;
        }
        const page = pages.get(m.item?.tab);
        if (!page || page.doc !== m.item.doc || m.item.profile !== profile) return;
        if (m.op === 'focus') {
            chrome.tabs.update(page.tab, {active:true}).then(t => chrome.windows.update(t.windowId,{focused:true})).catch(()=>{});
        } else if (['grant','yield'].includes(m.op)) {
            recordSpeechEvent(m.op,m.item,m);
            if (m.op==='grant') page.grant = {token:m.token,kind:m.kind};
            if (m.op === 'grant') page.summaryToken = m.kind==='alert' && m.alert==='summary' ? m.token : null;
            post(page.port,m);
        }
    });
    post(bridge,{op:'hello',profile,v:1,connection:crypto.randomUUID()});
}

// Only the explicitly selected summary alert may reach this fixed loopback endpoint.
// Restrict the request to an already loaded model. Never forward a redirect.
async function localSummary(text, words) {
    const origin = 'http://127.0.0.1:1234';
    const opts = {signal:AbortSignal.timeout(4500),redirect:'error',credentials:'omit'};
    const models = await fetch(origin + '/api/v0/models', opts);
    if (!models.ok) return null;
    const model = (await models.json()).data.find(m => m.state === 'loaded' && m.type === 'llm');
    if (!model) return null;
    const result = await fetch(origin + '/v1/chat/completions', {
        ...opts,method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({model:model.id,stream:false,max_tokens:words*3,
            messages:[{role:'system',content:'Summarize the following text in at most '+words+' words.'},
                {role:'user',content:text.slice(0,4000)}]})
    });
    const summary = result.ok && (await result.json()).choices?.[0]?.message?.content;
    return typeof summary === 'string' ? {summary} : null;
}
chrome.runtime.onMessage.addListener((request, sender, reply) => {
    if (request?.action !== 'ttsLocalSummary') return false;
    const page = pages.get(sender.tab?.id);
    if (!native || !page?.summaryToken || request.token !== page.summaryToken ||
        state?.alert !== 'summary' || sender.frameId !== 0 || typeof request.text !== 'string') return false;
    page.summaryToken = null;
    localSummary(request.text,state.words).then(reply,()=>reply(null));
    return true;
});

// Content scripts on explicitly configured sites need the same coordinator
// as built-in pages. Never turn broad host permissions into reader access.
function isReaderPage(href) {
    let url;
    try { url = new URL(href); } catch { return false; }
    const manifest = chrome.runtime.getManifest();
    const pattern = url.protocol === 'file:' && !url.hostname ? 'file:///*'
        : /^https?:$/.test(url.protocol) ? url.protocol + '//' + url.hostname + '/*' : null;
    return !!pattern && manifest.content_scripts.some(script =>
        script.js?.includes('modules/16-coordination.js') && script.matches.includes(pattern));
}

chrome.runtime.onConnect.addListener(port => {
    const from = port.sender;
    if (from?.id !== chrome.runtime.id) return;
    const panel = port.name === 'tts-panel' && ['options.html','popup.html'].some(p=>from.url?.split('#')[0] === chrome.runtime.getURL(p));
    const tab = from.tab?.id;
    if (!panel && (port.name !== 'tts-reader' || !Number.isInteger(tab) || from.frameId !== 0 ||
        !isReaderPage(from.url))) return;
    let page, closed = false;
    port.onDisconnect.addListener(() => {
        closed = true;
        panels.delete(port);
        if (page && pages.get(tab) === page) {
            pages.delete(tab);
            send({op:'offline',tab,doc:page.doc});
        }
        if (!pages.size && !panels.size) lost('Disconnected');
    });
    port.onMessage.addListener(async m => {
        await initialized;
        if (closed || !m || typeof m.op !== 'string') return;
        if (panel) {
            if (m.op === 'events') post(port,{op:'events',rows:speechEvents()});
            if (m.op === 'clearEvents') clearSpeechEvents();
            if (m.op === 'retry') { attempts=0; clearTimeout(retry); connect(); }
            if (m.op === 'independent' && typeof m.enabled === 'boolean') {
                if (changingMode || state?.active?.profile === profile || state?.blocked) {
                    return post(port, {op:'independentSaved', ok:false});
                }
                changingMode = true;
                try {
                    await chrome.storage.local.set({independentSpeech:m.enabled});
                    independent = m.enabled;
                } catch {
                    return post(port, {op:'independentSaved', ok:false});
                } finally {
                    changingMode = false;
                }
                post(port, {op:'independentSaved', ok:true});
                lost(independent ? 'Independent playback' : 'Connecting');
                connect();
            }
            if (['settings','play','pause','resume','stop','skip','focus','dismiss','confirmSilent'].includes(m.op)) send(m);
            if (m.op === 'get') status();
            return;
        }
        if (m.op === 'online' && !page && /^[\w-]{8,96}$/.test(m.doc)) {
            page = {tab,port,doc:m.doc};
            pages.set(tab,page);
            if (epoch) register(page);
            status();
            connect();
        } else if (page && pages.get(tab) === page) {
            if (m.op==='audio' && page.grant && page.grant.token===m.token &&
                ['start','end','cancel'].includes(m.event)) {
                recordSpeechEvent(m.event,{profile,tab},page.grant,m.backend);
                return;
            }
            if (!['manual','ready','stopped','bind','stop','pause','resume','heartbeat'].includes(m.op)) return;
            if (['manual','ready','stopped'].includes(m.op)) recordSpeechEvent(m.op,{profile,tab},m);
            if (m.op === 'stopped' && page.grant?.token === m.token) {
                page.summaryToken = null;
                page.grant = null;
            }
            // Forward only protocol fields. Panel commands are extension-page only.
            const {op,id,title,auto,token,natural,paragraph,offset,loop,unstarted,failed,partial,follow}=m;
            send({op,id,title,auto,token,natural,paragraph,offset,loop,unstarted,failed,partial,follow,tab,doc:page.doc});
        }
    });
    initialized.then(() => {
        if (closed) return;
        if (independent) health = 'Independent playback';
        if (panel) { panels.add(port); status(); connect(); }
    });
});
chrome.commands?.onCommand.addListener(command => {
    if (command === 'pause-resume') send({op:state?.paused ? 'resume':'pause'});
    if (command === 'stop-all') send({op:'stop'});
    if (command === 'skip') send({op:'skip'});
});
