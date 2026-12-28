(function () {
    'use strict';

    const ns = window.__TTSNS;
    if (!ns) {
        console.error('[TTSReader] __TTSNS not initialized — load order broken');
        return;
    }

    const { persistProfileSetting } = ns.helpers;
    // Overlay "Prompt" group (ChatGPT only): [id suffix, CONFIG key, setter, profile storage key, label].
    const PROMPT_TOGGLES = [
        ['enter-to-send', 'ENTER_TO_SEND_ENABLED', 'setEnterToSendEnabled', 'enterToSendEnabled', '⏎ Enter to send'],
        ['global-paste', 'GLOBAL_PASTE_ENABLED', 'setGlobalPasteEnabled', 'globalPasteEnabled', '📋 Global paste'],
        ['regular-paste', 'REGULAR_PASTE_ENABLED', 'setRegularPasteEnabled', 'regularPasteEnabled', '📄 Regular paste'],
        ['regular-auto-send', 'REGULAR_AUTO_SEND', 'setRegularAutoSendEnabled', 'regularAutoSend', '➡️ Regular auto-send'],
        ['regular-auto-send-in-input', 'REGULAR_AUTO_SEND_IN_INPUT', 'setRegularAutoSendInInputEnabled', 'regularAutoSendInInput', '⌨️ Auto-send in textbox'],
        ['double-click-edit', 'DOUBLE_CLICK_EDIT_ENABLED', 'setDoubleClickEditEnabled', 'doubleClickEditEnabled', '✏️ Double-click edit'],
        ['nice-auto-paste', 'NICE_AUTO_PASTE_ENABLED', 'setNiceAutoPasteEnabled', 'niceAutoPasteEnabled', '🧲 NICE auto-paste'],
        ['nice-auto-send', 'NICE_AUTO_SEND', 'setNiceAutoSendEnabled', 'niceAutoSend', '🚀 NICE auto-send']
    ];

    Object.assign(ns.TTSReader, {
        // SECTION 19: UI Build (overlay etc.)
        // -----------------------------------------------------------------------------
        // (See refactor_plan.md section B.1 for the canonical section list.)
        // =============================================================================

        installOverlayModes(panel, load, save, resetPosition) {
            const handle = panel.querySelector('#tts-overlay-handle');
            const controls = panel.querySelector('#tts-overlay-controls');
            const bar = controls.firstElementChild;
            const buttons = bar.querySelectorAll('[data-mode]');
            let width = panel.style.width;
            let mode = 'auto', timer, hovering = false, dragging = false, edited = false;
            panel.style.boxSizing = 'border-box';
            panel.style.maxHeight = 'calc(100vh - 16px)';
            panel.style.maxWidth = 'calc(100vw - 16px)';
            panel.style.overflowY = 'auto';

            // Keep the compact handle clear of the word and composer without
            // overwriting a saved drag position. Avoid moving a focused handle.
            const place = () => {
                if (!panel.isConnected || dragging) return;
                const rect = panel.getBoundingClientRect();
                const right = Math.max(8, innerWidth - rect.width - 8);
                const bottom = Math.max(8, innerHeight - rect.height - 8);
                let left = Math.max(8, Math.min(rect.left, right));
                let top = Math.max(8, Math.min(rect.top, bottom));
                if (controls.hidden && !hovering && !handle.matches(':focus-visible')) {
                    const word = this.currentWordRange?.getClientRects?.()[0] ||
                        this.currentWordSpan?.getBoundingClientRect?.();
                    const composer = this.isChatGPTPage && this.resolveSingleton?.('composer');
                    const avoid = [word, composer?.getBoundingClientRect?.()].filter(Boolean);
                    const clear = ([x, y]) => avoid.every(r => x >= r.right || y >= r.bottom ||
                        x + rect.width <= r.left || y + rect.height <= r.top);
                    [left, top] = [[left,top],[8,8],[right,8],[8,bottom],[right,bottom]].find(clear) || [left,top];
                }
                panel.style.left = left + 'px';
                panel.style.top = top + 'px';
            };
            this.placeCompactHandle = () => { if (controls.hidden) place(); };
            window.addEventListener('resize', place);
            const show = expanded => {
                if (!controls.hidden) width = panel.style.width;
                controls.hidden = !expanded;
                handle.setAttribute('aria-expanded', String(expanded));
                handle.textContent = expanded ? '▾' : '▸';
                panel.style.width = expanded ? width : '114px';
                panel.scrollTop = 0;
                place();
            };
            const arm = () => {
                clearTimeout(timer);
                if (mode === 'open' || controls.hidden || hovering || dragging) return;
                timer = setTimeout(() => {
                    if (panel.isConnected && !panel.querySelector(':focus-visible, input:focus, select:focus, textarea:focus')) show(false);
                }, 4000);
            };
            const select = value => {
                mode = ['closed', 'open'].includes(value) ? value : 'auto';
                for (const button of buttons) {
                    const active = button.dataset.mode === mode;
                    button.setAttribute('aria-pressed', String(active));
                    button.style.fontWeight = active ? 'bold' : 'normal';
                    button.style.background = active ? 'rgba(100, 155, 230, .32)' : 'transparent';
                }
                show(mode !== 'closed');
                arm();
            };
            for (const button of [handle, ...bar.children]) {
                button.style.cssText = 'font:inherit;font-size:11px;line-height:1.3;cursor:pointer;color:inherit;background:transparent;border:1px solid currentColor;border-radius:4px;padding:4px 2px;min-width:23px';
                button.addEventListener('mousedown', e => e.stopPropagation());
            }
            handle.addEventListener('click', () => {
                show(controls.hidden);
                arm();
            });
            bar.addEventListener('click', event => {
                const button = event.target.closest('button');
                if (!button) return;
                edited = true;
                select(button.dataset.mode || 'auto');
                if (!button.dataset.mode) resetPosition();
                if (controls.hidden) handle.focus({preventScroll:true});
                save(mode);
            });
            panel.addEventListener('pointerenter', e => { hovering = e.pointerType !== 'touch'; arm(); });
            panel.addEventListener('pointerleave', () => { hovering = false; arm(); this.placeCompactHandle(); });
            panel.addEventListener('pointerdown', () => {
                if (dragging) return;
                dragging = true;
                clearTimeout(timer);
                const released = () => {
                    dragging = false;
                    place();
                    window.removeEventListener('pointerup', released, true);
                    window.removeEventListener('pointercancel', released, true);
                    arm();
                };
                window.addEventListener('pointerup', released, true);
                window.addEventListener('pointercancel', released, true);
            });
            panel.addEventListener('focusin', arm);
            panel.addEventListener('focusout', arm);
            panel.addEventListener('keydown', e => {
                if (e.key === 'Escape' && mode !== 'open') {
                    show(false);
                    handle.focus({preventScroll:true});
                }
            });
            this.setOverlayMode = value => {
                edited = true;
                select(value);
                if (controls.hidden && controls.contains(document.activeElement)) handle.focus({preventScroll:true});
            };
            select('auto');
            load(value => { if (!edited && value) select(value); });
        },

        createUI() {
            document.documentElement.style.setProperty('--tts-focus-fade-ms', `${this.CONFIG.NAV_FOCUS_FADE_MS}ms`);
            // S3.12: forced user-select targets come from pack data on chatgpt.com (no site
            // rule when the list is empty); saved pages keep the pre-2026-09 selectors.
            const selectableTargets = this.isChatGPTPage
                ? (typeof this.packData === 'function' ? this.packData('styleTargetSelectors') : [])
                : ['[data-message-author-role]', '[data-message-author-role] *', 'section[data-turn]', 'section[data-turn] *'];
            const selectableTextRule = selectableTargets.length > 0
                ? `${selectableTargets.join(', ')} { user-select: text !important; -webkit-user-select: text !important; }`
                : '';
            const style = document.createElement('style');
            style.textContent = `
                :root {
                    --tts-ui-panel-bg: rgba(255, 255, 255, 0.9);
                    --tts-ui-panel-text: #111827;
                    --tts-ui-panel-border: rgba(31, 41, 55, 0.18);
                    --tts-ui-overlay-bg: rgba(255, 255, 255, 0.92);
                    --tts-ui-overlay-text: #111827;
                    --tts-ui-overlay-border: rgba(31, 41, 55, 0.22);
                }
                @media (prefers-color-scheme: dark) {
                    :root {
                        --tts-ui-panel-bg: rgba(0, 0, 0, 0.72);
                        --tts-ui-panel-text: #ffffff;
                        --tts-ui-panel-border: rgba(255, 255, 255, 0.18);
                        --tts-ui-overlay-bg: rgba(0, 0, 0, 0.75);
                        --tts-ui-overlay-text: #ffffff;
                        --tts-ui-overlay-border: rgba(255, 255, 255, 0.2);
                    }
                }
                /* ... (highlighting styles are the same) ... */
                #tts-control-panel {
                    color-scheme: light dark;
                    --tts-ui-panel-bg: light-dark(#fff, #161b22);
                    --tts-ui-panel-text: light-dark(#111827, #f3f4f6);
                    --tts-ui-panel-border: light-dark(#aab5c4, #586779);
                }
                #tts-control-panel .tts-copy-action {
                    flex: 1;
                    padding: 5px 8px;
                    border: 1px solid var(--tts-ui-panel-border);
                    border-radius: 5px;
                    background: light-dark(#e8f0fe, #283d59);
                    color: light-dark(#123d77, #e4efff);
                    font: inherit;
                    cursor: pointer;
                }
                #tts-control-panel :focus-visible {
                    outline: 2px solid light-dark(#174ea6, #9ec5ff) !important;
                    outline-offset: 2px;
                }
                .tts-current-sentence { background-color: rgba(46, 204, 113, 0.08) !important; box-shadow: inset 4px 0 0 #2ecc71 !important; transition: background-color 0.3s, box-shadow 0.3s; }
                .tts-current-word { background-color: rgba(250, 210, 50, 0.9) !important; font-weight: bold !important; color: black !important; border-radius: 3px; transform: scale(1.02); box-shadow: 0 2px 8px rgba(0,0,0,0.2); transition: background-color 0.1s, transform 0.1s; }
                ::highlight(tts-current-word) { background-color: rgba(250, 210, 50, 0.9); color: black; }
                .tts-navigation-focus { background-color: rgba(52, 152, 219, 0.3) !important; box-shadow: inset 4px 0 0 #3498db !important; transition: background-color 0.3s, box-shadow 0.3s; }
                .tts-focus-fade-out { box-shadow: none !important; background-color: transparent !important; transition: background-color var(--tts-focus-fade-ms, 500ms) ease, box-shadow var(--tts-focus-fade-ms, 500ms) ease; }
                .tts-overlay-hidden [data-tts-ui] { display: none !important; }
                ${selectableTextRule}

                /* NEW: In-game waypoint style pointer */
                #tts-pointer {
                    position: fixed;
                    width: 36px;
                    height: 44px;
                    background-color: #e74c3c;
                    opacity: 0;
                    visibility: hidden;
                    cursor: pointer;
                    z-index: 2147483646;
                    clip-path: polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%);
                    filter: drop-shadow(0 0 5px rgba(0,0,0,0.5));
                    transition: opacity 0.2s ease, visibility 0.2s ease, transform 0.1s linear;
                    pointer-events: none; /* Hide from mouse until visible */
                }
                #tts-pointer.visible {
                    opacity: 0.9;
                    visibility: visible;
                    pointer-events: auto; /* Allow clicks when visible */
                }
                #tts-pointer:hover {
                    opacity: 1;
                    transform: scale(1.15);
                }
            `;
            document.head.appendChild(style);

            // Create the single waypoint pointer
            const pointer = document.createElement('div');
            pointer.id = 'tts-pointer';
            pointer.setAttribute('data-tts-ui', 'true');
            pointer.setAttribute('aria-hidden', 'true');
            document.body.appendChild(pointer);

            pointer.addEventListener('click', () => {
                const currentSentence = document.querySelector('.tts-current-sentence');
                if (currentSentence) {
                    currentSentence.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            });

            // ... (rest of the UI panel code remains the same) ...
            const uiPanel = document.createElement('div');
            uiPanel.id = 'tts-control-panel';
            uiPanel.setAttribute('data-tts-ui', 'true');
            uiPanel.style.cssText = `position: fixed; top: 80px; left: 10%; width: 180px; padding: 8px; background: var(--tts-ui-panel-bg); color: var(--tts-ui-panel-text); border: 1px solid var(--tts-ui-panel-border); font-family: Arial, sans-serif; font-size: 13px; border-radius: 6px; cursor: move; z-index: 2147483647; user-select: none; -webkit-user-select: none;`;
            uiPanel.innerHTML = `
                <div style="font-weight:bold;display:flex;align-items:center;justify-content:space-between;gap:6px;touch-action:none">
                    TTS Reader<button id="tts-overlay-handle" type="button" aria-controls="tts-overlay-controls" aria-label="Toggle reader controls">▾</button>
                </div>
                <div id="tts-overlay-controls">
                <div role="group" aria-label="Overlay mode" style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin:6px 0">
                    <button type="button" data-mode="auto">Auto-collapse</button>
                    <button type="button" data-mode="closed">Keep collapsed</button>
                    <button type="button" data-mode="open">Keep open</button>
                    <button type="button" title="Restore the default overlay position and Auto-collapse">Reset preview</button>
                </div>
                <label for="tts-speed" style="display:block; margin-bottom:4px;">Requested speed: <span id="speed-value">${this.CONFIG.SPEECH_RATE.toFixed(1)}</span>x</label>
                <input type="range" id="tts-speed" min="0.5" max="5" step="0.1" value="${this.CONFIG.SPEECH_RATE}" style="width:100%;">
                <details style="font-size:12px;margin-bottom:6px">
                    <summary style="cursor:pointer">Last playback rate</summary>
                    <div id="tts-rate-info">No playback yet.</div>
                    <button type="button" id="tts-normal-rate">Use 1× speed</button>
                </details>
                <label for="tts-highlight-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-highlight-toggle" ${this.CONFIG.WORD_HIGHLIGHT_ENABLED ? 'checked' : ''} style="margin:0;">🖍️ Word highlight</label>
                <label for="tts-gap-trim-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-gap-trim-toggle" ${this.CONFIG.GAP_TRIM_ENABLED ? 'checked' : ''} style="margin:0;">✂️ Gap trim</label>
                <label for="tts-read-user-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-read-user-toggle" ${this.CONFIG.READ_USER_MESSAGES ? 'checked' : ''} style="margin:0;">👤 Read user msgs</label>
                <label for="tts-read-refs-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-read-refs-toggle" ${this.CONFIG.READ_REFERENCES ? 'checked' : ''} style="margin:0;">🔗 Read refs</label>
                <label for="tts-chat-style-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-chat-style-toggle" ${this.CONFIG.CHATGPT_TEXT_STYLING ? 'checked' : ''} style="margin:0;">🎨 Chat style</label>
                <label for="tts-low-gap-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-low-gap-toggle" ${this.CONFIG.LOW_GAP_MODE ? 'checked' : ''} style="margin:0;">⚡ Low-gap mode</label>
                <label for="tts-server-precache-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-server-precache-toggle" ${this.CONFIG.SERVER_PRECACHE_MODE ? 'checked' : ''} style="margin:0;">🛰️ Server precache</label>
                <label for="tts-auto-read-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-auto-read-toggle" ${this.CONFIG.AUTO_READ_NEW_MESSAGES ? 'checked' : ''} style="margin:0;">🤖 Auto-read new</label>
                <label for="tts-loop-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-loop-toggle" ${this.CONFIG.LOOP_ON_END ? 'checked' : ''} style="margin:0;">🔁 Loop to top</label>
                <label for="tts-autoscroll-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-autoscroll-toggle" ${this.CONFIG.AUTO_SCROLL_ENABLED ? 'checked' : ''} style="margin:0;">📜 Auto-scroll</label>
                <label for="tts-smart-copy-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-smart-copy-toggle" ${this.CONFIG.SMART_COPY_ENABLED ? 'checked' : ''} style="margin:0;">Smart copy</label>
                <label for="tts-nav-start-skip-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-nav-start-skip-toggle" ${this.CONFIG.APPLY_START_SKIP_TO_NAVIGATION_STARTS ? 'checked' : ''} style="margin:0;">Apply skip on nav</label>
                ${this.isChatGPTPage ? `
                <div style="font-weight:bold; margin-top:8px;">Prompt</div>
                ${PROMPT_TOGGLES.map(([id, configKey, , , label]) => `<label for="tts-${id}-toggle" style="display:flex; align-items:center; gap:6px; margin-top:6px; cursor:pointer;"><input type="checkbox" id="tts-${id}-toggle" ${this.CONFIG[configKey] ? 'checked' : ''} style="margin:0;">${label}</label>`).join('')}
                ` : ''}
                <div style="display:flex; align-items:center; gap:6px; margin-top:6px;">
                    <label for="tts-click-skip-words" style="flex:1; min-width:0;">Start +X words</label>
                    <input type="number" id="tts-click-skip-words" min="0" step="1" value="${this.CONFIG.CLICK_START_SKIP_WORDS}" style="width:72px; padding:2px; background: rgba(0,0,0,0.8); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:3px;">
                </div>
                <div style="display:flex; gap:6px; margin-top:6px;">
                    <button id="tts-copy-transcript-btn" type="button" class="tts-copy-action">Copy transcript</button>
                    <button id="tts-copy-selection-btn" type="button" class="tts-copy-action">Copy selection</button>
                </div>
                </div>
            `;
            document.body.appendChild(uiPanel);
            this.overlayPanel = uiPanel;
            this.applyOverlayPanelPosition(this.CONFIG.OVERLAY_POSITION);
            window.__TTSProfile?.watchTheme?.(uiPanel);
            const modeKey = 'ttsOverlayMode:' + this.settingsProfile;
            globalThis.chrome?.storage?.onChanged?.addListener((changes, area) => {
                if (area === 'local' && changes[modeKey]) {
                    this.setOverlayMode?.(changes[modeKey].newValue || 'auto');
                }
            });
            if (uiPanel.querySelector) this.installOverlayModes(uiPanel,
                done => chrome.storage.local.get(modeKey, items => {
                    if (!chrome.runtime.lastError) done(items?.[modeKey]);
                }),
                mode => chrome.storage.local.set({[modeKey]: mode}).catch(() =>
                    this.showNotification('Could not save overlay mode')),
                () => this.setOverlayPosition(null, {persist:true, silent:true}));

            const speedInput = document.getElementById('tts-speed');
            document.getElementById('tts-normal-rate')?.addEventListener('click', () => {
                speedInput.value = '1';
                speedInput.dispatchEvent(new Event('input'));
                speedInput.dispatchEvent(new Event('change'));
                this.showNotification('New speech will use 1×. Stop and play again to replace queued speech.');
            });
            speedInput.addEventListener('input', e => {
                this.CONFIG.SPEECH_RATE = parseFloat(e.target.value);
                document.getElementById('speed-value').textContent = this.CONFIG.SPEECH_RATE.toFixed(1);
            });
            speedInput.addEventListener('mousedown', e => e.stopPropagation());
            const highlightToggle = document.getElementById('tts-highlight-toggle');
            highlightToggle.addEventListener('change', e => {
                this.setWordHighlightEnabled(e.target.checked);
            });
            highlightToggle.addEventListener('mousedown', e => e.stopPropagation());
            const gapTrimToggle = document.getElementById('tts-gap-trim-toggle');
            gapTrimToggle.addEventListener('change', e => {
                this.setGapTrimEnabled(e.target.checked);
            });
            gapTrimToggle.addEventListener('mousedown', e => e.stopPropagation());
            const readUserToggle = document.getElementById('tts-read-user-toggle');
            readUserToggle.addEventListener('change', e => {
                this.setReadUserMessagesEnabled(e.target.checked);
            });
            readUserToggle.addEventListener('mousedown', e => e.stopPropagation());
            const readRefsToggle = document.getElementById('tts-read-refs-toggle');
            readRefsToggle.addEventListener('change', e => {
                this.setReadReferencesEnabled(e.target.checked);
            });
            readRefsToggle.addEventListener('mousedown', e => e.stopPropagation());
            const chatStyleToggle = document.getElementById('tts-chat-style-toggle');
            chatStyleToggle.addEventListener('change', e => {
                this.setChatGPTTextStylingEnabled(e.target.checked);
            });
            chatStyleToggle.addEventListener('mousedown', e => e.stopPropagation());
            const lowGapToggle = document.getElementById('tts-low-gap-toggle');
            lowGapToggle.addEventListener('change', e => {
                this.setLowGapMode(e.target.checked);
                persistProfileSetting(this.settingsProfile, 'lowGapMode', this.CONFIG.LOW_GAP_MODE);
            });
            lowGapToggle.addEventListener('mousedown', e => e.stopPropagation());
            const serverPrecacheToggle = document.getElementById('tts-server-precache-toggle');
            serverPrecacheToggle.addEventListener('change', e => {
                this.setServerPrecacheMode(e.target.checked);
                persistProfileSetting(this.settingsProfile, 'serverPrecacheMode', this.CONFIG.SERVER_PRECACHE_MODE);
            });
            serverPrecacheToggle.addEventListener('mousedown', e => e.stopPropagation());
            const autoReadToggle = document.getElementById('tts-auto-read-toggle');
            autoReadToggle.addEventListener('change', e => {
                this.setAutoReadEnabled(e.target.checked);
            });
            autoReadToggle.addEventListener('mousedown', e => e.stopPropagation());
            const loopToggle = document.getElementById('tts-loop-toggle');
            loopToggle.addEventListener('change', e => {
                this.setLoopEnabled(e.target.checked);
            });
            loopToggle.addEventListener('mousedown', e => e.stopPropagation());
            const autoScrollToggle = document.getElementById('tts-autoscroll-toggle');
            autoScrollToggle.addEventListener('change', e => {
                this.setAutoScrollEnabled(e.target.checked);
            });
            autoScrollToggle.addEventListener('mousedown', e => e.stopPropagation());
            const smartCopyToggle = document.getElementById('tts-smart-copy-toggle');
            smartCopyToggle.addEventListener('change', (e) => {
                this.setSmartCopyEnabled(e.target.checked);
                persistProfileSetting(this.settingsProfile, 'smartCopyEnabled', this.CONFIG.SMART_COPY_ENABLED);
            });
            smartCopyToggle.addEventListener('mousedown', (e) => e.stopPropagation());
            const navStartSkipToggle = document.getElementById('tts-nav-start-skip-toggle');
            navStartSkipToggle.addEventListener('change', (e) => {
                this.setApplyStartSkipToNavigationStarts(e.target.checked, true);
                persistProfileSetting(this.settingsProfile, 'applyStartSkipToNavigationStarts', this.CONFIG.APPLY_START_SKIP_TO_NAVIGATION_STARTS);
            });
            navStartSkipToggle.addEventListener('mousedown', (e) => e.stopPropagation());
            if (this.isChatGPTPage) {
                PROMPT_TOGGLES.forEach(([id, configKey, setter, storageKey]) => {
                    const toggle = document.getElementById(`tts-${id}-toggle`);
                    toggle.addEventListener('change', e => {
                        this[setter](e.target.checked);
                        persistProfileSetting(this.settingsProfile, storageKey, this.CONFIG[configKey]);
                    });
                    toggle.addEventListener('mousedown', e => e.stopPropagation());
                });
            }
            const clickSkipWordsInput = document.getElementById('tts-click-skip-words');
            clickSkipWordsInput.addEventListener('input', (e) => {
                this.setClickStartSkipWords(e.target.value, true);
                persistProfileSetting(this.settingsProfile, 'clickStartSkipWords', this.CONFIG.CLICK_START_SKIP_WORDS);
                e.target.value = String(this.CONFIG.CLICK_START_SKIP_WORDS);
            });
            clickSkipWordsInput.addEventListener('change', (e) => {
                this.setClickStartSkipWords(e.target.value, true);
                persistProfileSetting(this.settingsProfile, 'clickStartSkipWords', this.CONFIG.CLICK_START_SKIP_WORDS);
                e.target.value = String(this.CONFIG.CLICK_START_SKIP_WORDS);
            });
            clickSkipWordsInput.addEventListener('mousedown', (e) => e.stopPropagation());
            const copyTranscriptButton = document.getElementById('tts-copy-transcript-btn');
            copyTranscriptButton.addEventListener('click', (e) => {
                e.preventDefault();
                this.copyTranscriptFromOverlay();
            });
            copyTranscriptButton.addEventListener('mousedown', (e) => e.stopPropagation());
            const copySelectionButton = document.getElementById('tts-copy-selection-btn');
            copySelectionButton.addEventListener('click', (e) => {
                e.preventDefault();
                this.copySelectionFromOverlay();
            });
            copySelectionButton.addEventListener('mousedown', (e) => e.stopPropagation());
            this.makeDraggable(uiPanel, (position) => {
                this.setOverlayPosition(position, { persist: true, silent: true });
            });

            if (this.CONFIG.SHOW_DIAGNOSTICS_PANEL) {
                const diagnostics = document.createElement('div');
                diagnostics.id = 'tts-diagnostics-panel';
                diagnostics.setAttribute('data-tts-ui', 'true');
                diagnostics.setAttribute('aria-hidden', 'true');
                diagnostics.style.cssText = 'position: fixed; right: 12px; bottom: 12px; background: var(--tts-ui-overlay-bg); color: var(--tts-ui-overlay-text); border: 1px solid var(--tts-ui-overlay-border); padding: 6px 8px; border-radius: 6px; font-family: Arial, sans-serif; font-size: 11px; z-index: 2147483647; pointer-events: none; user-select: none; -webkit-user-select: none;';
                // S7.1: timing text in its own span child — the drift badge
                // (25-prompt-send-part1.js) renders as a sibling, and 65-prewrap
                // rewrites only this span on its cadence.
                const diagnosticsTiming = document.createElement('span');
                diagnosticsTiming.id = 'tts-diagnostics-timing';
                diagnosticsTiming.textContent = 'gap: -- ms | wrap: -- ms';
                diagnostics.appendChild(diagnosticsTiming);
                document.body.appendChild(diagnostics);
                this.diagnosticsPanel = diagnostics;
            }

            const progress = document.createElement('div');
            progress.id = 'tts-progress-panel';
            progress.setAttribute('data-tts-ui', 'true');
            progress.setAttribute('aria-hidden', 'true');
            progress.style.cssText = 'position: fixed; right: 12px; bottom: 44px; background: var(--tts-ui-overlay-bg); color: var(--tts-ui-overlay-text); border: 1px solid var(--tts-ui-overlay-border); padding: 6px 8px; border-radius: 6px; font-family: Arial, sans-serif; font-size: 11px; z-index: 2147483647; pointer-events: none; user-select: none; -webkit-user-select: none; opacity: 0; transition: opacity 0.2s ease;';
            progress.textContent = 'Reading 0/0';
            document.body.appendChild(progress);
            this.progressPanel = progress;
            this.ensureNavigationTrailLayer();
            this.applyOverlayVisibility();
        },

        syncPromptToggles() {
            PROMPT_TOGGLES.forEach(([id, configKey]) => {
                const toggle = document.getElementById(`tts-${id}-toggle`);
                if (toggle) toggle.checked = Boolean(this.CONFIG[configKey]);
            });
        },

        // MODIFIED: This function is now mostly disabled for TTS reading.
        // =============================================================================
    });
})();
