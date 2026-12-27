(function () {
    'use strict';
    const ns = window.__TTSNS;
    if (!ns) return;

    // Only coordinates references. Reply text, DOM nodes and playback callbacks stay in this document.
    class Channel {
        constructor(reader) {
            this.reader = reader;
            this.doc = crypto.randomUUID();
            this.refs = new Map();
            this.outbox = new Map();
            this.health = 'Connecting';
            try { this.open(); }
            catch { this.offline('Disconnected'); }
            window.addEventListener?.('pagehide', () => {
                if (this.grant) this.halt(false);
            });
        }
        open() {
            const port = this.port = chrome.runtime.connect({name:'tts-reader'});
            port.onMessage.addListener(m => {
                if (port === this.port) this.receive(m);
            });
            port.onDisconnect.addListener(() => {
                if (port !== this.port) return;
                this.port = null;
                this.offline('Disconnected');
                setTimeout(() => {
                    if (chrome.runtime?.id && !this.port) this.open();
                }, 1000);
            });
            port.postMessage({op:'online',doc:this.doc});
        }
        send(message) {
            if (this.health !== 'online') return false;
            try { this.port.postMessage(message); return true; }
            catch { this.offline('Disconnected'); return false; }
        }
        offline(reason) {
            this.health = reason;
            if (this.grant) this.halt(false);
        }
        receive(m) {
            const r = this.reader;
            if (m.op === 'state') {
                if (this.independent && !m.independent && r.isPlaybackSessionActive()) r.stopTTS(false);
                this.independent = m.independent;
                this.profile = m.profile;
                this.paused = m.state?.paused;
                this.busy = !!(m.state?.active || m.state?.blocked);
                if (m.health !== 'online') return this.offline(m.health);
                this.health = 'online';
                const previousMissing = this.missing;
                this.missing = new Set(m.state.items.filter(i=>!i.online && i.profile===m.profile).map(i=>i.id));
                // Sync may have arrived before the missing IDs. An already
                // rendered conversation needs no further DOM mutations.
                if (r.isChatGPTPage && [...this.missing].some(id => !previousMissing?.has(id) && !this.refs.has(id))) {
                    this.restore();
                }
                const known = new Set(m.state.items.map(i=>i.id));
                for (const [id,ref] of this.refs) {
                    if (ref.registered && !known.has(id) && this.grant?.item.id !== id) this.refs.delete(id);
                }
                for (const i of m.state.items) {
                    if (i.profile !== m.profile) continue;
                    this.outbox.delete(i.id);
                    const ref = this.refs.get(i.id);
                    if (ref) ref.registered = true;
                    if (!i.online && (ref?.node?.isConnected || (!ref?.node && ref?.resume))) {
                        this.send({op:'bind',id:i.id,title:document.title});
                    }
                }
                return;
            }
            if (m.op === 'sync') {
                if (this.ack) this.send(this.ack);
                for (const ready of this.outbox.values()) this.send(ready);
                if (r.isChatGPTPage) this.restore();
                return;
            }
            if (m.op === 'alreadySeen') {
                this.outbox.delete(m.id);
                if (!this.refs.get(m.id)?.registered) this.refs.delete(m.id);
                return;
            }
            if (m.op === 'renewed') {
                if (m.token === this.grant?.token && this.allowed()) this.expires = Date.now() + this.grant.leaseMs;
                return;
            }
            if (m.op === 'yield') {
                if (!this.grant) {
                    if (this.ack?.token === m.token) this.send(this.ack);
                    else if (m.when==='now' && m.item?.doc===this.doc && m.item?.profile===this.profile &&
                        !this.independent && !this.draining && this.health==='online') {
                        // Worker died between the host saving ownership and this
                        // document receiving it. Never infer silence from a timeout.
                        const context = r.serverAudioContext;
                        r.stopTTS(false);
                        this.confirmStopped({op:'stopped',token:m.token,natural:false,unstarted:true},context);
                    }
                    return;
                }
                if (this.grant?.token !== m.token) return;
                this.when = m.when;
                if (m.when === 'now' || r.isPaused || r.waitingForMoreContent) this.halt(false);
                else if (m.when === 'sentence' && r.replyStream?.waiting) {
                    const cursor = r.replyStream.cursor;
                    this.halt(false,{paragraphIndex:r.replyStream.index,startCharIndex:cursor.start});
                }
                return;
            }
            if (m.op !== 'grant' || this.grant || this.health !== 'online' || this.independent || this.ack?.token === m.token) return;
            this.grant = m;
            this.expires = m.leaseMs ? Date.now()+m.leaseMs : Infinity;
            this.heartbeat = setInterval(()=>{
                if (this.grant === m && this.allowed()) this.send({op:'heartbeat',token:m.token});
            },15000);
            this.when = '';
            this.wordOffset = null;
            const ref = this.refs.get(m.item.id);
            if (ref?.cancelled || (ref?.streaming && !r.CONFIG.AUTO_READ_NEW_MESSAGES)) return this.halt(true);
            if (m.kind === 'alert') {
                this.announce(m,ref).catch(() => {
                    if (this.grant === m) this.halt(true);
                });
            } else if (ref?.start) {
                const start = ref.start;
                if (ref.continuous) delete ref.start;
                r.clearActiveAutoReadScope();
                r.continuousReadingActive = ref.continuous;
                start(true);
            } else if (ref) {
                r.refreshParagraphsIfNeeded(true);
                const node = ref.node;
                if (node && !node.isConnected) return this.halt(false, ref.resume);
                let pos = ref.resume || (node && r.resolveAutoReadStartForMessage(node));
                if (node && (ref.resume || m.item.paragraph || m.item.offset)) {
                    const para = r.getAssistantParagraphs(node)[m.item.paragraph];
                    if (para) pos = {paragraphIndex:r.paragraphsList.indexOf(para),startCharIndex:m.item.offset};
                }
                if (ref.resume?.failed) {
                    // Keep text and DOM identity in this document. Only numeric offsets cross profiles.
                    const para = node ? r.getAssistantParagraphs(node)[m.item.paragraph] :
                        r.paragraphsList.find(p => p.element === ref.resume.element);
                    if (!r.canRetryServerSentence(ref.resume, para, node)) return this.halt(false, ref.resume);
                    pos = {paragraphIndex:r.paragraphsList.indexOf(para),startCharIndex:ref.resume.startCharIndex};
                }
                if (!pos || !r.paragraphsList[pos.paragraphIndex]) return this.halt(false, ref.resume);
                if (node) {
                    const initial = r.resolveAutoReadStartForMessage(node) || pos;
                    r.setActiveAutoReadScope(node,initial.paragraphIndex,initial.startCharIndex);
                    r.lastAutoReadMessageElement = node;
                } else r.clearActiveAutoReadScope();
                this.wordOffset = pos.startCharIndex;
                r.continuousReadingActive = true;
                if (ref.streaming && r.CONFIG.AUTO_READ_NEW_MESSAGES) r.beginReplyStream(node, pos);
                else r.readFromParagraph(pos.paragraphIndex,{startCharIndex:pos.startCharIndex});
            } else this.halt(false);
        }
        allowed() {
            if (!this.grant) return false;
            if (this.health === 'online' && Date.now() < this.expires) return true;
            this.halt(false);
            return false;
        }
        audio(event,backend) {
            if (!this.grant) return;
            this.backend = event === 'start' ? backend : null;
            this.send({op:'audio',event,backend,token:this.grant.token});
        }
        request(start) {
            if (this.grant) return start(this.allowed());
            const id = crypto.randomUUID();
            this.refs.set(id, {start,continuous:this.reader.continuousReadingActive});
            if (!this.send({op:'manual',id,title:document.title})) {
                this.refs.delete(id);
                start(false);
                this.reader.showNotification('Speech unavailable. Open the TTS extension to reconnect or choose independent playback.');
            }
        }
        // Store an exact continuation at the end of a sentence. A manual switch uses the last word boundary.
        boundary(index, offset, loop = false) {
            if (!this.grant || (!loop && this.when !== 'sentence') || !this.when) return false;
            this.loopYield = loop && this.when === 'loop';
            this.halt(this.loopYield,{paragraphIndex:index,startCharIndex:offset});
            return true;
        }
        halt(natural, position) {
            this.position = position;
            this.natural = natural;
            this.reader.stopTTS(false);
        }
        release(saved) {
            const grant = this.grant;
            if (!grant) return;
            const r = this.reader;
            if (this.backend) this.audio('cancel',this.backend);
            this.grant = null;
            clearInterval(this.heartbeat);
            const ref = this.refs.get(grant.item.id);
            const pos = this.position || {paragraphIndex:saved.paragraphIndex,startCharIndex:saved.startCharIndex};
            const natural = this.natural ?? true;
            this.natural = this.position = undefined;
            // The host decides whether to return after draining the queue.
            // Keep the local document reference until its next state retires it.
            const loop = !!this.loopYield;
            this.loopYield = false;
            if (grant.kind === 'read' && ref) {
                if (!natural || loop) ref.resume = pos;
                else this.refs.delete(grant.item.id);
            }
            const paragraph = r.paragraphsList[pos.paragraphIndex];
            const ack = {op:'stopped',token:grant.token,natural,loop,
                paragraph:Math.max(0,ref?.node ? r.getAssistantParagraphs(ref.node).indexOf(paragraph) : pos.paragraphIndex),
                offset:Math.max(0,pos.startCharIndex || 0)};
            if (pos.failed) ack.failed = true;
            const context = this.chime;
            this.chime = null;
            if (context) context.close().catch(()=>{});
            this.confirmStopped(ack,saved.context,context);
        }
        confirmStopped(ack,...contexts) {
            const r = this.reader;
            this.draining = ack;
            const check = () => {
                if (this.draining !== ack) return;
                if (this.grant || this.independent) { this.draining=null; return; }
                if (r.speechSynthesis.speaking || r.speechSynthesis.pending ||
                    contexts.some(ctx=>ctx && ctx.state!=='closed')) {
                    setTimeout(check,100);
                    return;
                }
                this.draining = null;
                this.ack = ack;
                this.send(ack);
            };
            check();
        }

        async announce(m,ref) {
            const r = this.reader;
            if (m.alert === 'none') return this.halt(true);
            if (m.alert === 'chime') {
                const ctx = this.chime = new AudioContext();
                const tone = ctx.createOscillator(), gain = ctx.createGain();
                tone.connect(gain).connect(ctx.destination);
                tone.frequency.value = 740;
                gain.gain.setValueAtTime(0.001,ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.001,r.getSpeechVolume()*0.1),ctx.currentTime+0.012);
                gain.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+0.16);
                const done = () => { if (this.grant === m) this.halt(true); };
                tone.onended = () => {
                    if (this.grant === m) this.audio('end','chime');
                    done();
                };
                tone.start();
                this.audio('start','chime');
                tone.stop(ctx.currentTime+0.17);
                setTimeout(done,1200);
                await ctx.resume();
                return;
            }
            let speech = 'New response in ' + document.title + '.';
            if (['preview','summary'].includes(m.alert) && ref?.node) {
                const text = (ref.node.innerText || ref.node.textContent || '').trim()
                    .replace(/^(?:sure|certainly|of course)[!,.\s]+/i,'').slice(0,4000);
                let result;
                if (m.alert === 'summary') {
                    try { result = await chrome.runtime.sendMessage({action:'ttsLocalSummary',text,token:m.token}); }
                    catch { /* use the excerpt */ }
                }
                speech += ' ' + (result?.summary || text).split(/\s+/).slice(0,m.words).join(' ');
            }
            if (this.grant === m) r.triggerTTS(speech);
        }

        async key(node, partial = false) {
            const r = this.reader;
            const exchange = r.exchangeForElement(node);
            const key = r.exchangeKey(exchange);
            // A growing reply needs an identity that survives the final text and a reload.
            const text = [this.profile,location.origin,location.pathname,key ||
                r.exchanges().indexOf(exchange),partial && key ? '\0stream' : node.textContent.trim()].join('\n');
            const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
            return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
        }
        async restore() {
            if (!this.missing?.size) return;
            for (const exchange of this.reader.exchanges().slice(-100)) {
                const node = this.reader.resolveInExchange('assistantUnit',exchange);
                if (!node) continue;
                let id = await this.key(node);
                if (!this.missing?.has(id) && this.reader.streamKey?.(node)) id = await this.key(node,true);
                if (node.isConnected && this.missing?.has(id)) {
                    this.refs.set(id,{node,streaming:node===this.reader.getLatestAssistantMessageElement() &&
                        this.reader.isReplyStreaming?.()});
                    this.send({op:'bind',id,title:document.title});
                }
            }
        }
        begin() {
            clearTimeout(this.timer);
            this.cancelled = false;
            const node = this.reader.getLatestAssistantMessageElement();
            this.pending = {previous:node?.textContent,previousNode:node,path:location.pathname,started:Date.now()};
            this.timer = setTimeout(()=>this.sample(),400);
        }
        observe() {
            const r = this.reader;
            this.previous = r.getLatestAssistantMessageElement();
            document.addEventListener('keydown',e=>{
                if (e.key === 'Enter' && !e.shiftKey && !e.isComposing &&
                    r.resolveSingleton('composer')?.contains(e.target)) this.begin();
            },true);
            document.addEventListener('click',e=>{
                if (r.resolveSingleton('stopButton','streaming')?.contains(e.target)) {
                    const id = this.pending?.earlyId;
                    this.pending=null;
                    this.cancelled=true;
                    const ref = this.refs.get(id);
                    if (ref) ref.cancelled = true;
                    if (id && this.grant?.item.id === id) this.halt(true);
                }
                else if (r.resolveSingleton('sendButton','composing')?.contains(e.target)) this.begin();
            },true);
        }
        changed() {
            if (this.independent) return;
            if (this.missing?.size) {
                clearTimeout(this.restoreTimer);
                this.restoreTimer=setTimeout(()=>this.restore(),700);
            }
            // Keep one scheduled sample even during continuous DOM mutations.
            if (!this.timer) this.timer = setTimeout(()=>this.sample(),180);
        }
        async sample() {
            clearTimeout(this.timer);
            this.timer = null;
            const r=this.reader;
            if (this.independent || !r.isChatGPTPage) return;
            const streaming = r.getAuditState() === 'streaming';
            if (this.cancelled) {
                if (!streaming) this.cancelled=false;
                else this.timer=setTimeout(()=>this.sample(),400);
                return;
            }
            if (!this.pending && streaming) this.pending = {path:location.pathname,started:Date.now(),
                previousNode:this.previous,previous:this.previous?.textContent};
            if (!this.pending) this.previous=r.getLatestAssistantMessageElement();
            const turn=this.pending;
            if (!turn) return;
            if (turn.path !== location.pathname) {
                // A new chat gets a conversation route during the first response.
                if (turn.path.includes('/c/') || !location.pathname.includes('/c/')) {
                    this.pending=null;
                    return;
                }
                turn.path=location.pathname;
            }
            if (Date.now()-turn.started>600000) { this.pending=null; return; }
            const node=r.getLatestAssistantMessageElement();
            const text=node?.textContent?.trim();
            if (turn.text !== text || streaming) {
                turn.text=text;
                turn.last=Date.now();
            }
            const auto = !!r.CONFIG.AUTO_READ_NEW_MESSAGES;
            const follow = auto && this.grant?.kind === 'read' && !!(r.CONFIG.LOOP_ON_END || r.CONFIG.AUTO_READ_LOOP_CURRENT_MESSAGE);
            const priorKey = turn.previousNode && r.streamKey?.(turn.previousNode);
            const previous = turn.previous?.trim() === text &&
                (turn.previousNode === node || !priorKey || priorKey === r.streamKey?.(node));
            if (streaming && turn.earlyId) {
                const ref = this.refs.get(turn.earlyId);
                if (ref && ref.node !== node && node && turn.key && turn.key === r.streamKey(node)) ref.node = node;
            }
            if (streaming && !turn.earlyId && auto && !this.paused && (!this.busy || follow) &&
                text && !previous && this.profile && this.health === 'online' &&
                r.isAutoReadEligibleMessage(node) && !node.querySelector('[role="alert"]') &&
                r.streamStart?.(node)) {
                // One ID per growing reply. Do not queue fragments in other profiles.
                const id = await this.key(node,true);
                if (this.pending !== turn || turn.earlyId || !node.isConnected || turn.path !== location.pathname) return;
                turn.key = r.streamKey(node);
                turn.earlyId = id;
                this.refs.set(id,{node,streaming:true});
                this.send({op:'ready',id,title:document.title,auto,partial:true,follow});
            }
            if (streaming || !text || previous || !this.profile ||
                Date.now()-turn.last < Math.max(900,r.CONFIG.AUTO_READ_STABLE_MS || 0)) {
                this.timer=setTimeout(()=>this.sample(),400);
                return;
            }
            if (!r.isAutoReadEligibleMessage(node) || node.querySelector('[role="alert"]') ||
                /^(something went wrong|error generating|you stopped this response)/i.test(text)) {
                this.pending=null;
                return;
            }
            const id=turn.earlyId || await this.key(node);
            if (turn !== this.pending || !node.isConnected || turn.path!==location.pathname ||
                text!==node.textContent.trim() || r.getAuditState()==='streaming') return;
            this.pending=null;
            this.previous=node;
            if (turn.earlyId) {
                const ref=this.refs.get(id);
                if (!ref || ref.registered || this.grant?.item.id===id) return;
            } else if (this.refs.has(id)) return;
            const ready={op:'ready',id,title:document.title,auto,follow};
            this.refs.set(id,{node});
            this.outbox.set(id,ready);
            if (this.outbox.size > 100) {
                const oldest=this.outbox.keys().next().value;
                this.outbox.delete(oldest);
                this.refs.delete(oldest);
            }
            this.send(ready);
        }
    }

    Object.assign(ns.TTSReader,{
        initCoordinator() {
            if (this.channel || !chrome.runtime?.connect) return;
            this.channel = new Channel(this);
            if (this.isChatGPTPage) this.channel.observe();
        },
        coordinated() { return !!this.channel && !this.channel.independent; },
        coordinatedEnd(index) {
            if (!this.coordinated()) return false;
            const node = this.channel.refs.get(this.channel.grant?.item.id)?.node;
            const next = this.paragraphsList[index+1];
            if (next && (!node || node.contains(next.element))) return false;
            if (this.CONFIG.LOOP_ON_END || (node && this.CONFIG.AUTO_READ_LOOP_CURRENT_MESSAGE)) this.loopToTop();
            else this.stopTTS(false);
            return true;
        }
    });
})();
