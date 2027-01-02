(function () {
    'use strict';

    const ns = window.__TTSNS;
    if (!ns) {
        console.error('[TTSReader] __TTSNS not initialized — load order broken');
        return;
    }

    Object.assign(ns.TTSReader, {
        // SECTION 15: Server TTS
        // -----------------------------------------------------------------------------
        // (See refactor_plan.md section B.1 for the canonical section list.)
        // =============================================================================

        ensureServerAudioGraph() {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return null;
            if (!this.serverAudioContext || this.serverAudioContext.state === 'closed') {
                this.serverAudioContext = new AudioCtx({ latencyHint: 'interactive' });
                this.serverAudioGainNode = this.serverAudioContext.createGain();
                this.serverAudioGainNode.connect(this.serverAudioContext.destination);
            }
            if (!this.serverAudioGainNode) {
                this.serverAudioGainNode = this.serverAudioContext.createGain();
                this.serverAudioGainNode.connect(this.serverAudioContext.destination);
            }
            this.serverAudioGainNode.gain.value = this.getSpeechVolume();
            return this.serverAudioContext;
        },

        isServerAudioPlaybackAvailable() {
            return Boolean(this.serverReverbAudio ||
                (this.serverAudioContext && (this.serverCurrentSource || this.scheduledNextSource)));
        },

        isServerAudioPlaying() {
            if (this.serverReverbAudio) return !this.serverReverbAudio.element.paused;
            return Boolean(
                this.serverAudioContext &&
                (this.serverCurrentSource || this.scheduledNextSource) &&
                this.serverAudioContext.state === 'running'
            );
        },

        isServerAudioPaused() {
            if (this.serverReverbAudio) return this.serverReverbAudio.element.paused;
            return Boolean(
                this.serverAudioContext &&
                (this.serverCurrentSource || this.scheduledNextSource) &&
                this.serverAudioContext.state === 'suspended'
            );
        },

        stopCurrentServerSource() {
            const media = this.serverReverbAudio;
            if (media) {
                this.serverReverbAudio = null;
                const { element } = media;
                if (media.frame != null) cancelAnimationFrame(media.frame);
                element.onended = element.onerror = element.onplaying = element.ontimeupdate = null;
                element.pause();
                element.removeAttribute('src');
                element.load();
                URL.revokeObjectURL(media.url);
            }
            if (!this.serverCurrentSource) return;
            try {
                this.serverCurrentSource.onended = null;
                this.serverCurrentSource.stop();
                this.serverCurrentSource.disconnect();
            } catch (_error) {
                // Ignore races where source already ended.
            }
            this.serverCurrentSource = null;
        },

        cancelScheduledNext() {
            if (!this.scheduledNextSource) return;
            try {
                this.scheduledNextSource.onended = null;
                this.scheduledNextSource.stop();
                this.scheduledNextSource.disconnect();
            } catch (_error) {
                // Ignore races where source already played or stopped.
            }
            this.scheduledNextSource = null;
        },

        canLookAheadOnServer() {
            // Legacy loopback scheduling predates the precache toggle. A newly
            // configured endpoint must never receive future text with it off.
            return this.CONFIG.SERVER_PRECACHE_MODE || !this.CONFIG.VOICE_URI?.startsWith('server:custom/');
        },

        deferServerLookahead() {
            const uri = this.CONFIG.VOICE_URI;
            if (!uri?.startsWith('server:custom/')) return false;
            const selected = this.serverVoices?.find(voice => voice.voiceURI === uri);
            // A saved voice can be selected before the catalog arrives.
            return !selected || selected.reverb === true;
        },

        isReverbServerResponse(response) {
            return response.reverb === true && response.encoded === true && response.submittedSpeed === 1;
        },

        async playReverbServerAudio(wav, { current, started, ended, failed, sentence }) {
            if (this.coordinated?.() && !this.channel.allowed()) return;
            const element = new Audio();
            const requestedRate = Number(this.CONFIG.SPEECH_RATE);
            const appliedRate = Number.isFinite(requestedRate) ? Math.max(0.5, Math.min(2.25, requestedRate)) : 1;
            element.defaultPlaybackRate = appliedRate;
            element.playbackRate = appliedRate;
            element.preservesPitch = true;
            element.volume = this.getSpeechVolume();
            const url = URL.createObjectURL(wav);
            const media = { element, url, frame: null, started: false, pauseRequested: false };
            this.serverReverbAudio = media;
            const active = () => current() && this.serverReverbAudio === media;
            const finish = callback => {
                if (this.serverReverbAudio !== media) return;
                this.stopCurrentServerSource();
                if (current()) callback();
            };
            element.onended = () => finish(ended);
            element.onerror = () => finish(failed);

            let highlightFrame;
            if (sentence) {
                const words = Array.from(sentence.text.matchAll(/\S+/g), match => match.index);
                let wordIndex = -1;
                const updateWord = () => {
                    if (!active() || element.paused || !Number.isFinite(element.duration) || !element.duration || !words.length) return;
                    const position = sentence.text.length * element.currentTime / element.duration;
                    let next = Math.max(0, wordIndex);
                    while (next + 1 < words.length && words[next + 1] <= position) next++;
                    if (next === wordIndex) return;
                    wordIndex = next;
                    const offset = sentence.startOffset + words[next];
                    if (this.coordinated?.()) this.channel.wordOffset = offset;
                    this.highlightWordByCharIndex(offset);
                };
                highlightFrame = () => {
                    media.frame = null;
                    if (!active() || element.paused) return;
                    updateWord();
                    media.frame = requestAnimationFrame(highlightFrame);
                };
                element.ontimeupdate = updateWord;
            }

            element.onplaying = () => {
                if (!active() || element.paused) return;
                if (highlightFrame && media.frame == null) highlightFrame();
                if (media.started) return;
                media.started = true;
                const limit = requestedRate > appliedRate ? ' Playback limit is 2.25×.' : '';
                this.lastRateLabel = `Reverb · ${requestedRate}× requested · ${element.playbackRate}× playback · 1× synthesis.` +
                    (sentence ? ' Word timing is estimated.' : '') + limit;
                const info = globalThis.document?.getElementById?.('tts-rate-info');
                if (info) info.textContent = this.lastRateLabel;
                started();
            };
            try {
                element.src = url;
                await element.play();
            } catch (error) {
                if (this.serverReverbAudio !== media || (error.name === 'AbortError' && media.pauseRequested)) return;
                this.stopCurrentServerSource();
                if (current()) throw error;
            }
        },

        async scheduleNextSentence(state, nextIndex, currentBufferDuration) {
            if (!this.canLookAheadOnServer()) return;
            if (this.coordinated?.() || nextIndex >= state.sentences.length) return;
            const context = this.serverAudioContext;
            const current = this.serverCurrentSource;
            if (!context || !current || state.playbackSessionId !== this.playbackSessionId) return;
            const nextStartTime = this.serverPlaybackStartTime + currentBufferDuration;
            try {
                const prepared = await this.getOrPrepareServerSentenceAudioElement(state, nextIndex);
                // A slow fetch can finish after onended already started reactive playback.
                if (!this.canLookAheadOnServer() || state.playbackSessionId !== this.playbackSessionId || state !== this.serverPlaybackState ||
                    current !== this.serverCurrentSource || !prepared?.audioBuffer || !prepared.payload) return;
                const next = context.createBufferSource();
                next.buffer = prepared.audioBuffer;
                next.connect(this.serverAudioGainNode);
                next.onended = () => {
                    if (next !== this.scheduledNextSource || state !== this.serverPlaybackState ||
                        state.playbackSessionId !== this.playbackSessionId) return;
                    this.scheduledNextSource = null;
                    this.playServerSentence(state, nextIndex + 1);
                };
                next.start(nextStartTime);
                this.scheduledNextSource = next;
                const sentence = state.sentences[nextIndex];
                const delay = Math.max(0, (nextStartTime - context.currentTime) * 1000);
                this.scheduleServerWordHighlights(sentence.text, sentence.startOffset,
                    prepared.audioBuffer.duration * 1000, delay);
            } catch {
                // The foreground onended handler will try this sentence when it is due.
                this.logPlaybackGuardEvent('lookahead-failed', {
                    paragraphIndex: state.paragraphIndex, sentenceIndex: nextIndex
                });
            }
        },

        setServerDegraded(degraded) {
            if (!!this.serverDegraded === degraded) return;
            this.serverDegraded = degraded;
            this.sendRuntimeMessageAsync({action:'serverTtsStatus', degraded}).catch(() => {});
        },

        failServerSentence(state, sentenceIndex, phase) {
            const {paragraphIndex} = state;
            const sentence = state.sentences[sentenceIndex];
            const para = this.paragraphsList[paragraphIndex];
            const failures = (this.serverFailures || 0) + 1;
            const delay = failures < 2 ? 0 : Math.min(30, 2 ** (failures - 2));
            const pos = {
                paragraphIndex, startCharIndex: sentence.startOffset, failed: true,
                element: para?.element, stream: this.replyStream?.node, path: location.pathname,
                prefix: para?.text.slice(0, sentence.startOffset + sentence.text.length),
                retryAt: Date.now() + delay * 1000, failures
            };
            console.warn('[TTS] Server sentence failed', {phase, paragraphIndex, sentenceIndex, failures});
            if (failures >= 3) this.setServerDegraded(true);
            const shared = this.coordinated?.();
            if (shared) this.channel.halt(false, pos);
            else {
                this.stopTTS(false);
                this.serverRetry = pos;
            }
            const message = failures >= 3 ? 'Server speech repeatedly failed.' : 'Server speech stopped.';
            const action = shared ? 'Choose Resume in the queue' : 'Use Pause/Resume';
            this.showNotification(message + ' ' + action + (delay ? ' in ' + delay + 's' : '') + ' to retry.');
        },

        canRetryServerSentence(pos, para, node) {
            if (pos.retryAt > Date.now()) {
                this.showNotification('Wait ' + Math.ceil((pos.retryAt - Date.now()) / 1000) + 's before retrying.');
                return false;
            }
            if (!para || location.pathname !== pos.path || !para.text.startsWith(pos.prefix) ||
                (node ? !node.isConnected : para.element !== pos.element || !pos.element?.isConnected)) {
                this.showNotification('Text changed. Select the sentence again.');
                return false;
            }
            this.serverFailures = pos.failures;
            return true;
        },

        retryServerSentence() {
            const pos = this.serverRetry;
            this.refreshParagraphsIfNeeded(true);
            const index = this.paragraphsList.findIndex(p => p.element === pos.element);
            if (!this.canRetryServerSentence(pos, this.paragraphsList[index], pos.stream)) return;
            this.serverRetry = null;
            this.continuousReadingActive = true;
            if (pos.stream) this.beginReplyStream(pos.stream, {...pos, paragraphIndex:index});
            else this.readFromParagraph(index, {startCharIndex:pos.startCharIndex});
        },

        async pauseServerAudioPlayback() {
            const media = this.serverReverbAudio;
            if (media) {
                if (media.element.paused) return false;
                media.pauseRequested = true;
                media.element.pause();
                return true;
            }
            if (!this.serverAudioContext) return false;
            if (this.serverAudioContext.state !== 'running') return false;
            try {
                await this.serverAudioContext.suspend();
                return true;
            } catch (_error) {
                return false;
            }
        },

        async resumeServerAudioPlayback() {
            const media = this.serverReverbAudio;
            if (media) {
                try {
                    await media.element.play();
                    if (this.serverReverbAudio !== media || media.element.paused) return false;
                    media.pauseRequested = false;
                    return true;
                } catch (_error) {
                    if (this.serverReverbAudio === media && !media.started) media.element.onerror?.();
                    return false;
                }
            }
            if (!this.serverAudioContext) return false;
            if (this.serverAudioContext.state === 'running') return true;
            try {
                const context = this.serverAudioContext;
                await context.resume();
                return context === this.serverAudioContext && context.state === 'running';
            } catch (_error) {
                return false;
            }
        },

        getMaxSynthBacklog() {
            const configured = Math.max(0, Number(this.CONFIG.MAX_SYNTH_BACKLOG) || 0);
            if (!this.CONFIG.LOW_GAP_MODE) return configured;
            return Math.max(configured, 2);
        },

        getSpeechChunkMaxChars() {
            const configured = Math.max(80, Number(this.CONFIG.SPEECH_CHUNK_MAX_CHARS) || 220);
            if (!this.CONFIG.LOW_GAP_MODE) return configured;
            return Math.max(configured, 320);
        },

        getSpeechChunkGapMs() {
            if (this.CONFIG.LOW_GAP_MODE) return 0;
            return Math.max(0, Number(this.CONFIG.SPEECH_CHUNK_GAP_MS) || 0);
        },

        getEffectiveQueueLookahead() {
            if (this.coordinated?.() || this.replyStream) return 0;
            const configured = Math.max(0, Math.round(Number(this.CONFIG.QUEUE_LOOKAHEAD) || 0));
            return configured;
        },

        getServerPrecacheWordBudget() {
            const configured = Math.max(10, Math.round(Number(this.CONFIG.SERVER_PRECACHE_WORD_BUDGET) || 100));
            if (!this.CONFIG.LOW_GAP_MODE) return configured;
            return Math.max(configured, 220);
        },

        getServerPrecacheMaxSentences() {
            const configured = Math.max(1, Math.round(Number(this.CONFIG.SERVER_PRECACHE_MAX_SENTENCES) || 8));
            if (!this.CONFIG.LOW_GAP_MODE) return configured;
            return Math.max(configured, 14);
        },

        getServerHandoffWaitMs() {
            const configured = Math.max(0, Math.round(Number(this.CONFIG.SERVER_HANDOFF_WAIT_MS) || 120));
            if (!this.CONFIG.LOW_GAP_MODE) return configured;
            return Math.max(configured, 220);
        },

        setEnterToSendEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.ENTER_TO_SEND_ENABLED === nextValue) return;
            this.CONFIG.ENTER_TO_SEND_ENABLED = nextValue;
            if (!silent) {
                this.showNotification(`Enter-to-send ${nextValue ? 'on' : 'off'}`);
            }
        },

        setGlobalPasteEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.GLOBAL_PASTE_ENABLED === nextValue) return;
            this.CONFIG.GLOBAL_PASTE_ENABLED = nextValue;
            if (!silent) {
                this.showNotification(`Global paste ${nextValue ? 'on' : 'off'}`);
            }
        },

        setRegularPasteEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.REGULAR_PASTE_ENABLED === nextValue) return;
            this.CONFIG.REGULAR_PASTE_ENABLED = nextValue;
            if (!silent) {
                this.showNotification(`Regular paste ${nextValue ? 'on' : 'off'}`);
            }
        },

        setRegularAutoSendEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.REGULAR_AUTO_SEND === nextValue) return;
            this.CONFIG.REGULAR_AUTO_SEND = nextValue;
            if (!silent) {
                this.showNotification(`Regular auto-send ${nextValue ? 'on' : 'off'}`);
            }
        },

        setRegularAutoSendInInputEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.REGULAR_AUTO_SEND_IN_INPUT === nextValue) return;
            this.CONFIG.REGULAR_AUTO_SEND_IN_INPUT = nextValue;
            if (!silent) {
                this.showNotification(`Textbox auto-send ${nextValue ? 'on' : 'off'}`);
            }
        },

        setNiceAutoPasteEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.NICE_AUTO_PASTE_ENABLED === nextValue) return;
            this.CONFIG.NICE_AUTO_PASTE_ENABLED = nextValue;
            if (!silent) {
                this.showNotification(`NICE auto-paste ${nextValue ? 'on' : 'off'}`);
            }
        },

        setNiceAutoSendEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.NICE_AUTO_SEND === nextValue) return;
            this.CONFIG.NICE_AUTO_SEND = nextValue;
            if (!silent) {
                this.showNotification(`NICE auto-send ${nextValue ? 'on' : 'off'}`);
            }
        },

        shouldInjectCustomCopyButtons() {
            if (!this.CONFIG.COPY_BUTTON_ENABLED) return false;
            return this.isConversationSurfaceAvailable();
        },

        getCopyButtonTargets() {
            const targets = [];
            if (!this.isChatGPTPage) {
                this.getConversationMessageElements().forEach((messageElement) => {
                    const role = this.getMessageRoleFromElement(messageElement);
                    if (role !== 'assistant' && role !== 'user') return;
                    const contentNode = this.getPreferredMessageContentNode(messageElement);
                    if (!contentNode) return;
                    targets.push({ placement: contentNode, content: contentNode, role });
                });
                return targets;
            }
            // S3.7: per exchange. ChatGPT's own Copy suppresses ours; PLACEMENT (after the
            // action bar, else after the markdown root) is separate from the copied CONTENT.
            if (typeof this.exchanges !== 'function') return targets;
            this.exchanges().forEach((exchangeEl) => {
                const content = this.resolveInExchange('assistantMarkdownRoot', exchangeEl);
                const nativeCopy = this.resolveInExchange('copyResponseButton', exchangeEl);
                const placement = nativeCopy || !content
                    ? null
                    : (this.resolveInExchange('responseActionBar', exchangeEl) || content);
                // Drop rows left at an old spot: the bar and native Copy mount after streaming.
                exchangeEl.querySelectorAll('.tmx-copy-row').forEach((row) => {
                    if (row.previousElementSibling !== placement) row.remove();
                });
                if (placement) targets.push({ placement, content, role: 'assistant' });
            });
            return targets;
        },

        addCopyButton(placement, content, role = 'assistant') {
            if (!placement || !placement.isConnected || !content) return;

            const adjacentRow = placement.nextElementSibling && placement.nextElementSibling.classList
                && placement.nextElementSibling.classList.contains('tmx-copy-row')
                ? placement.nextElementSibling
                : null;
            if (placement.dataset.tmxCopyButtonAttached === '1' && adjacentRow) return;
            if (adjacentRow) adjacentRow.remove();

            const row = document.createElement('div');
            row.className = 'tmx-copy-row';
            row.setAttribute('data-tmx-control', 'copy-row');
            row.setAttribute('aria-hidden', 'true');
            row.style.cssText = 'display:flex; justify-content:flex-end; margin-top:8px;';
            const copyButton = document.createElement('button');
            copyButton.className = 'tmx-copy-button';
            copyButton.setAttribute('data-tmx-control', 'copy-button');
            copyButton.setAttribute('aria-hidden', 'true');
            copyButton.type = 'button';
            copyButton.textContent = 'Copy';
            copyButton.style.cssText = 'padding:3px 8px; font-size:12px; line-height:1.2; border:none; border-radius:6px; background:#0b5ed7; color:#fff; cursor:pointer;';
            copyButton.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                // S5 parity fix: the markdown root can be REPLACED while the action
                // bar (and this row) survives — resolve the exchange's CURRENT
                // markdown root at click time instead of the node captured when the
                // row was injected. Saved pages keep the captured content node.
                let source = content;
                if (this.isChatGPTPage && typeof this.exchangeForElement === 'function' && typeof this.resolveInExchange === 'function') {
                    try {
                        const exchangeEl = this.exchangeForElement(placement);
                        source = (exchangeEl && this.resolveInExchange('assistantMarkdownRoot', exchangeEl)) || content;
                    } catch (_error) {
                        source = content;
                    }
                }
                const text = this.extractConversationTextFromNode(source);
                if (!text) return;
                const payload = this.formatSmartCopyEntries([{ role, text }]);
                if (!payload) return;
                this.copyTextToClipboard(payload)
                    .then((ok) => this.showNotification(ok ? 'Copied to clipboard.' : 'Copy failed.'));
            });

            row.appendChild(copyButton);
            placement.insertAdjacentElement('afterend', row);
            placement.dataset.tmxCopyButtonAttached = '1';
        },

        removeCopyButtons() {
            document.querySelectorAll('.tmx-copy-row, .tmx-copy-button').forEach((node) => node.remove());
            document.querySelectorAll('[data-tmx-copy-button-attached]').forEach((node) => {
                delete node.dataset.tmxCopyButtonAttached;
            });
        },

        updateCopyButtons() {
            if (!this.CONFIG.COPY_BUTTON_ENABLED) {
                this.removeCopyButtons();
                return;
            }
            this.applySmartCopySelectionAllowlist();
            if (!this.shouldInjectCustomCopyButtons()) {
                this.removeCopyButtons();
                return;
            }
            this.getCopyButtonTargets().forEach(({ placement, content, role }) => this.addCopyButton(placement, content, role));
        },

        setCopyButtonEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.COPY_BUTTON_ENABLED === nextValue) return;
            this.CONFIG.COPY_BUTTON_ENABLED = nextValue;
            this.updateCopyButtons();
            if (!silent) {
                this.showNotification(`Copy buttons ${nextValue ? 'on' : 'off'}`);
            }
        },

        handleDoubleClickEdit(event) {
            if (!this.isChatGPTPage || !this.CONFIG.DOUBLE_CLICK_EDIT_ENABLED) return;
            if (typeof this.exchangeForElement !== 'function') return;
            // S3.9: hit-test the userUnit of the exchange holding the target.
            const exchangeEl = this.exchangeForElement(event.target);
            const userUnit = exchangeEl && this.resolveInExchange('userUnit', exchangeEl);
            if (!userUnit || !userUnit.contains(event.target)) return;
            const editButton = this.resolveInExchange('editMessageButton', exchangeEl);
            if (!editButton) return;
            const key = this.exchangeKey(exchangeEl);
            editButton.click();
            this.focusEditSurface(exchangeEl, key, Date.now() + 1000);
        },

        focusEditSurface(exchangeEl, key, deadline) {
            // Focus lands inside the edited exchange's edit form, never a code editor elsewhere.
            // The form mounts a moment after the click, so poll until the deadline.
            setTimeout(() => {
                const current = exchangeEl.isConnected
                    ? exchangeEl
                    : this.exchanges().find((candidate) => this.exchangeKey(candidate) === key);
                const form = current && this.resolveInExchange('editSurfaceForm', current);
                const editor = form && form.querySelector('[contenteditable="true"], textarea');
                if (editor) {
                    editor.focus();
                    return;
                }
                if (Date.now() < deadline) this.focusEditSurface(exchangeEl, key, deadline);
            }, 80);
        },

        attachDoubleClickListeners() {
            // S3.9: one delegated listener; the hit-test happens per event.
            if (!this.isChatGPTPage || this.doubleClickEditHandler) return;
            this.doubleClickEditHandler = (event) => this.handleDoubleClickEdit(event);
            document.addEventListener('dblclick', this.doubleClickEditHandler);
        },

        setDoubleClickEditEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.DOUBLE_CLICK_EDIT_ENABLED === nextValue) return;
            this.CONFIG.DOUBLE_CLICK_EDIT_ENABLED = nextValue;
            if (!silent) {
                this.showNotification(`Double-click edit ${nextValue ? 'on' : 'off'}`);
            }
        },

        checkAndCloseLimitWarnings() {
            if (!this.isChatGPTPage || !this.CONFIG.AUTO_CLOSE_LIMIT_WARNING) return;
            // S3.11: close controls come from pack data and count only inside a visible
            // dialog about a limit. Pack v2 has no usageLimitClose list yet (the dialog was
            // never observed live), so today this is a no-op.
            const selectors = typeof this.packData === 'function' ? this.packData('usageLimitClose') : [];
            if (selectors.length === 0) return;
            const closeButtons = [];
            document.querySelectorAll('[role="dialog"]').forEach((dialog) => {
                if (typeof dialog.checkVisibility !== 'function' || !dialog.checkVisibility()) return;
                if (!/(limit|usage|cap|plan)/i.test(dialog.textContent || '')) return;
                try {
                    closeButtons.push(...dialog.querySelectorAll(selectors.join(', ')));
                } catch (_error) {
                    // Fail soft: a malformed pack selector closes nothing.
                }
            });
            closeButtons.forEach((button) => {
                if (button.dataset.tmxLimitCloseScheduled === '1') return;
                button.dataset.tmxLimitCloseScheduled = '1';
                setTimeout(() => {
                    if (this.CONFIG.AUTO_CLOSE_LIMIT_WARNING && button.isConnected) {
                        button.click();
                    }
                    delete button.dataset.tmxLimitCloseScheduled;
                }, this.CONFIG.LIMIT_WARNING_DELAY_MS);
            });
        },

        setAutoCloseLimitWarningEnabled(enabled, silent = false) {
            const nextValue = Boolean(enabled);
            if (this.CONFIG.AUTO_CLOSE_LIMIT_WARNING === nextValue) return;
            this.CONFIG.AUTO_CLOSE_LIMIT_WARNING = nextValue;
            if (nextValue) this.checkAndCloseLimitWarnings();
            if (!silent) {
                this.showNotification(`Auto-close warning ${nextValue ? 'on' : 'off'}`);
            }
        },

        setLimitWarningDelay(delayMs, silent = false) {
            const parsed = Number(delayMs);
            if (!Number.isFinite(parsed)) return;
            const clamped = Math.max(100, Math.round(parsed));
            this.CONFIG.LIMIT_WARNING_DELAY_MS = clamped;
            if (!silent) {
                this.showNotification(`Warning delay ${clamped} ms`);
            }
        },

        // ... (All functions from waitForPageLoad to triggerTTS are unchanged) ...
        waitForPageLoad() {
            if (document.readyState === 'complete') {
                setTimeout(() => { this.pageFullyLoaded = true; }, 1000);
            } else {
                window.addEventListener('load', () => setTimeout(() => { this.pageFullyLoaded = true; }, 2000));
            }
        },

        // =============================================================================
    });
})();
