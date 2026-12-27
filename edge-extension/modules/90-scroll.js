(function () {
    'use strict';

    const ns = window.__TTSNS;
    if (!ns) {
        console.error('[TTSReader] __TTSNS not initialized — load order broken');
        return;
    }

    Object.assign(ns.TTSReader, {
        // SECTION 20: Scroll & Pointer
        // -----------------------------------------------------------------------------
        // (See refactor_plan.md section B.1 for the canonical section list.)
        // =============================================================================

        gentleScrollToElement(element) {
            if (!element) return;
            if (element.isConnected === false) return;
            const now = Date.now();
            if (now - this.lastScrollTime < this.CONFIG.SCROLL_THROTTLE_MS) return;

            const rect = element.getBoundingClientRect();
            const padding = this.CONFIG.SCROLL_EDGE_PADDING;
            if (rect.top < padding || rect.bottom > window.innerHeight - padding) {
                this.lastScrollTime = now;
                element.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
            }
        },

        canAutoScrollNow() {
            if (!this.continuousReadingActive || this.isPaused) return false;
            if (this.isNavigating || this.navKeyHeld) return false;
            if (Date.now() < this.userInteractingUntil) return false;
            return true;
        },

        scrollReadingLine(element, range) {
            const doc = element.ownerDocument;
            const win = doc?.defaultView;
            const root = doc?.scrollingElement;
            if (!win || !root || !element.getBoundingClientRect) {
                element.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
                return;
            }
            let host = root;
            for (let p = element.parentElement; p && p !== root; p = p.parentElement) {
                if (p.scrollHeight > p.clientHeight && /^(auto|scroll)$/.test(win.getComputedStyle(p).overflowY)) {
                    host = p;
                    break;
                }
            }
            const box = host === root ? null : host.getBoundingClientRect();
            let top = Math.max(0, box?.top ?? 0);
            let bottom = Math.min(win.innerHeight, box?.bottom ?? win.innerHeight);
            // A fixed banner or sticky toolbar can overlap a nested scrollport.
            // Sample its edges, ignoring our own overlay and full-height layouts.
            const x = box ? (box.left + box.right) / 2 : win.innerWidth / 2;
            for (const y of [top + 1, bottom - 1]) {
                for (const layer of doc.elementsFromPoint?.(x, y) || []) {
                    if (layer === host || layer.contains(host) || layer.closest('[data-tts-ui]')) continue;
                    if (!['fixed', 'sticky'].includes(win.getComputedStyle(layer).position)) continue;
                    const r = layer.getBoundingClientRect();
                    if (r.height >= (bottom - top) / 2) continue;
                    if (r.top <= top + 1 && r.bottom > top) top = r.bottom;
                    if (r.bottom >= bottom - 1 && r.top < bottom) bottom = r.top;
                }
            }
            if (this.isChatGPTPage) {
                const composer = this.resolveSingleton?.('composer');
                const edge = composer?.getBoundingClientRect?.().top;
                if (edge > top + (bottom - top) / 2) bottom = Math.min(bottom, edge);
            }
            const height = bottom - top;
            if (height < 40) return;
            const rect = range?.getClientRects?.()[0] || element.getBoundingClientRect();
            // For a long paragraph use its first line until a word is highlighted.
            const line = rect.height > height / 2 ? rect.top + 20 : rect.bottom;
            if (rect.top >= top + 8 && line <= top + height * 0.81) return;
            const delta = line - (top + height * 0.73);
            const next = Math.min(host.scrollHeight - host.clientHeight, Math.max(0, host.scrollTop + delta));
            if (Math.abs(next - host.scrollTop) < 1) return;
            const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
            host.scrollTo({top:next, behavior:reduced ? 'instant' : 'smooth'});
            return true;
        },

        followHighlightedLine() {
            this.placeCompactHandle?.();
            if (!this.CONFIG.AUTO_SCROLL_ENABLED || this.CONFIG.AUTO_SCROLL_MODE !== 'paragraph' ||
                !this.canAutoScrollNow() || this.autoScrollInProgress || !this.lastSpokenElement?.isConnected) return;
            const now = Date.now();
            if (now - this.lastScrollTime < this.CONFIG.SCROLL_THROTTLE_MS) return;
            if (this.scrollElementToCenter(this.lastSpokenElement)) this.lastScrollTime = now;
        },

        scrollElementToCenter(element) {
            if (!element) return;
            if (element.isConnected === false) return;
            const span = this.currentWordSpan;
            const word = span?.isConnected && element.contains?.(span) ? span : element;
            const range = this.currentWordRange;
            if (!this.scrollReadingLine(word, range && element.contains?.(range.startContainer) ? range : null)) return;
            this.autoScrollInProgress = true;
            if (this.autoScrollInProgressId) {
                clearTimeout(this.autoScrollInProgressId);
            }
            this.autoScrollInProgressId = setTimeout(() => {
                this.autoScrollInProgress = false;
                this.autoScrollInProgressId = null;
            }, this.CONFIG.AUTO_SCROLL_SUPPRESS_SCROLL_MS);
            return true;
        },

        markUserInteraction() {
            if (this.autoScrollInProgress) return;
            this.userInteractingUntil = Date.now() + this.CONFIG.AUTO_SCROLL_USER_PAUSE_MS;
            this.scheduleAutoScrollResume();
        },

        scheduleAutoScrollResume() {
            if (!this.CONFIG.AUTO_SCROLL_ENABLED) return;
            if (this.autoScrollResumeId) {
                clearTimeout(this.autoScrollResumeId);
            }
            const delay = Math.max(0, this.userInteractingUntil - Date.now());
            this.autoScrollResumeId = setTimeout(() => {
                this.autoScrollResumeId = null;
                if (this.canAutoScrollNow() && this.lastSpokenElement) {
                    this.scrollElementToCenter(this.lastSpokenElement);
                }
            }, delay);
        },

        maybeAutoScrollOnStart() {
            if (!this.CONFIG.AUTO_SCROLL_ENABLED) return;
            if (this.CONFIG.AUTO_SCROLL_MODE !== 'paragraph') return;
            if (this.canAutoScrollNow() && this.lastSpokenElement) {
                this.scrollElementToCenter(this.lastSpokenElement);
            } else {
                this.scheduleAutoScrollResume();
            }
        },

        startAutoScroll() {
            if (!this.CONFIG.AUTO_SCROLL_ENABLED) return;
            if (this.CONFIG.AUTO_SCROLL_MODE !== 'interval') return;
            if (this.autoScrollIntervalId) return;
            this.autoScrollIntervalId = setInterval(() => {
                if (!this.canAutoScrollNow()) return;
                if (this.lastSpokenElement) {
                    this.scrollElementToCenter(this.lastSpokenElement);
                }
            }, this.CONFIG.AUTO_SCROLL_INTERVAL_MS);
        },

        stopAutoScroll() {
            if (this.autoScrollIntervalId) {
                clearInterval(this.autoScrollIntervalId);
                this.autoScrollIntervalId = null;
            }
            if (this.autoScrollResumeId) {
                clearTimeout(this.autoScrollResumeId);
                this.autoScrollResumeId = null;
            }
        },

        // REWRITTEN: New intelligent waypoint arrow logic
        updatePointerArrow() {
            const currentSentence = document.querySelector('.tts-current-sentence');
            const pointer = document.getElementById('tts-pointer');

            // Exit conditions: No sentence, paused, or no pointer element.
            if (!currentSentence || !pointer || this.isPaused || !this.continuousReadingActive) {
                this.hidePointerArrow();
                this.pointerLoopId = requestAnimationFrame(() => this.updatePointerArrow());
                return;
            }

            const rect = currentSentence.getBoundingClientRect();
            const viewport = { w: window.innerWidth, h: window.innerHeight };

            // THE CRUCIAL CHECK: If the element is visible on screen, hide the arrow.
            const isVisible = rect.bottom > 0 && rect.top < viewport.h;
            if (isVisible) {
                this.hidePointerArrow();
                this.pointerLoopId = requestAnimationFrame(() => this.updatePointerArrow());
                return;
            }

            // --- If we reach here, the element is OFF-SCREEN ---
            pointer.classList.add('visible');

            // 1. Define the center of the screen (our arrow's origin)
            const origin = { x: viewport.w / 2, y: viewport.h / 2 };

            // 2. Define the target (the center of the off-screen element)
            const target = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };

            // 3. Calculate the angle from origin to target
            const angleDeg = Math.atan2(target.y - origin.y, target.x - origin.x) * (180 / Math.PI) + 90;

            // 4. Position the arrow on a small circle around the screen's center
            const radius = 80; // How far from the center the arrow sits
            const angleRad = (angleDeg - 90) * (Math.PI / 180);
            const pointerPos = {
                x: origin.x + radius * Math.cos(angleRad),
                y: origin.y + radius * Math.sin(angleRad)
            };

            // 5. Apply the position and rotation
            pointer.style.left = `${pointerPos.x}px`;
            pointer.style.top = `${pointerPos.y}px`;
            pointer.style.transform = `translate(-50%, -50%) rotate(${angleDeg}deg)`;

            this.pointerLoopId = requestAnimationFrame(() => this.updatePointerArrow());
        },

        // Helper to hide the single arrow
        hidePointerArrow() {
            const pointer = document.getElementById('tts-pointer');
            if (pointer) {
                pointer.classList.remove('visible');
            }
        },

        // ... (showNotification and makeDraggable are unchanged) ...
        // =============================================================================
    });
})();
