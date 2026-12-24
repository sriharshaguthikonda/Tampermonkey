(function () {
    'use strict';
    const ns = window.__TTSNS;
    if (!ns) return;

    Object.assign(ns.TTSReader, {
        nextStreamSlice(paragraphs, cursor, final) {
            for (let index = cursor.index; index < paragraphs.length; index++) {
                const source = paragraphs[index].text;
                let start = index === cursor.index ? cursor.start : 0;
                while (start < source.length && /\s/u.test(source[start])) start++;
                if (start >= source.length) continue;
                const stops = /[.!?。？！]+["'”’)]*/gu;
                stops.lastIndex = start;
                let match;
                while ((match = stops.exec(source))) {
                    const end = stops.lastIndex;
                    if (end < source.length && !/\s/u.test(source[end]) && !/[。？！]/u.test(match[0])) continue;
                    if (match[0] === '.' && /\b(?:Mr|Mrs|Dr|Ms|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e)$/i.test(
                        source.slice(Math.max(start, match.index - 10), match.index))) continue;
                    return {index,start,end,text:source.slice(start,end)};
                }
                if (!final && index === paragraphs.length - 1) return null;
                const end = source.trimEnd().length;
                return {index,start,end,text:source.slice(start,end)};
            }
            return null;
        },

        isReplyStreaming() {
            return this.isChatGPTPage && (this.getAuditState
                ? this.getAuditState() === 'streaming'
                : !!this.resolveSingleton('stopButton', 'streaming'));
        },

        streamKey(node) {
            return this.isChatGPTPage ? this.exchangeKey(this.exchangeForElement(node)) : null;
        },

        streamStart(node) {
            this.refreshParagraphsIfNeeded(true);
            const start = this.resolveAutoReadStartForMessage(node);
            if (!start) return null;
            const paragraphs = this.getAssistantParagraphs(node);
            const cursor = {index: paragraphs.indexOf(this.paragraphsList[start.paragraphIndex]), start: start.startCharIndex};
            return cursor.index >= 0 && this.nextStreamSlice(paragraphs, cursor, false) ? start : null;
        },

        beginReplyStream(node, pos) {
            const index = this.getAssistantParagraphs(node).indexOf(this.paragraphsList[pos.paragraphIndex]);
            if (index < 0) return this.stopTTS(false);
            this.replyStream = {node, key:this.streamKey(node), path:location.pathname, started:Date.now(),
                cursor:{index, start:pos.startCharIndex}, lastChange:Date.now()};
            this.advanceReplyStream();
        },

        clearReplyStream() {
            clearTimeout(this.replyStream?.timer);
            this.replyStream = null;
        },

        // Move only after an engine reports that the current sentence finished.
        // Re-resolve the turn on every boundary because streaming replaces nodes.
        advanceReplyStream() {
            const stream = this.replyStream;
            if (!stream || !this.continuousReadingActive) return;
            clearTimeout(stream.timer);
            const wait = () => {
                stream.timer = setTimeout(() => {
                    if (this.replyStream === stream) this.advanceReplyStream();
                }, 250);
            };
            if (stream.path !== location.pathname) {
                if (stream.path.includes('/c/') || !location.pathname.includes('/c/')) return this.stopTTS(false);
                stream.path = location.pathname;
            }
            if (!this.CONFIG.AUTO_READ_NEW_MESSAGES || Date.now() - stream.started > 600000) return this.stopTTS(false);
            if (this.isPaused) return wait();
            let node = stream.node;
            if (!node.isConnected) {
                const current = this.getLatestAssistantMessageElement();
                if (!current || !stream.key || this.streamKey(current) !== stream.key) return this.stopTTS(false);
                stream.node = node = current;
                this.activeAutoReadMessageElement = this.lastAutoReadMessageElement = node;
                if (this.coordinated?.()) {
                    const ref = this.channel.refs.get(this.channel.grant?.item.id);
                    if (ref) ref.node = node;
                }
            }
            if (!this.isAutoReadEligibleMessage(node) || node.querySelector('[role="alert"]')) return this.stopTTS(false);
            const streaming = this.isReplyStreaming();
            const text = node.textContent;
            if (stream.snapshot !== text || streaming) stream.lastChange = Date.now();
            const final = !streaming && Date.now() - stream.lastChange >= Math.max(900, this.CONFIG.AUTO_READ_STABLE_MS || 0);
            if (stream.snapshot === text && !final && stream.waiting) return wait();
            stream.snapshot = text;
            this.refreshParagraphsIfNeeded(true);
            const paragraphs = this.getAssistantParagraphs(node);
            // Appending is safe. A rewritten prefix invalidates the saved offsets.
            if (stream.prefix && !paragraphs[stream.cursor.index]?.text.startsWith(stream.prefix)) {
                return this.stopTTS(false);
            }
            const piece = this.nextStreamSlice(paragraphs, stream.cursor, final);
            if (!piece) {
                if (!final) { stream.waiting = true; return wait(); }
                this.clearReplyStream();
                if (this.coordinated?.()) {
                    const ref = this.channel.refs.get(this.channel.grant?.item.id);
                    if (ref) ref.streaming = false;
                }
                if (this.CONFIG.LOOP_ON_END || this.CONFIG.AUTO_READ_LOOP_CURRENT_MESSAGE) this.loopToTop();
                else this.stopTTS(false);
                return;
            }
            stream.waiting = false;
            stream.piece = piece;
            stream.prefix = paragraphs[piece.index].text.slice(0, piece.end);
            stream.index = this.paragraphsList.indexOf(paragraphs[piece.index]);
            this.readFromParagraph(stream.index, {startCharIndex:piece.start});
        },

        finishReplySlice() {
            if (this.nextAutoRead && !this.coordinated?.()) {
                const next = this.nextAutoRead;
                this.nextAutoRead = null;
                if (this.CONFIG.AUTO_READ_NEW_MESSAGES && next === this.getLatestAssistantMessageElement()) {
                    this.stopTTS(false);
                    this.startAutoReadFromLatestAssistant();
                    return true;
                }
            }
            const stream = this.replyStream;
            if (!stream) return false;
            if (!stream.piece) return true;
            const {index, end} = stream.piece;
            stream.piece = null;
            stream.cursor = {index, start:end};
            if (this.coordinated?.() && this.channel.boundary(stream.index, end)) return true;
            this.advanceReplyStream();
            return true;
        },
    });
})();
