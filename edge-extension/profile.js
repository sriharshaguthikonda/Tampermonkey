(function () {
    'use strict';

    const SETTINGS_STORAGE_KEY = 'settingsByProfile';
    const PROFILE_CHATGPT = 'chatgpt';
    const PROFILE_LOCAL = 'local';
    const PROFILE_FILE = 'file';
    const PROFILE_OTHER = 'other';

    const BASE_DEFAULT_SETTINGS = {
        speechRate: 5,
        voiceUri: '',
        emojiVoiceMappings: [],
        wordHighlight: true,
        gapTrim: true,
        readUserMessages: false,
        readReferences: false,
        chatgptTextStyling: false,
        serverPrecacheMode: true,
        serverTextNormalizationEnabled: true,
        serverQuotePolicy: 'strip',
        serverNormalizePunctuation: true,
        serverNormalizeWhitespace: true,
        serverRemoveCitationMarkers: true,
        serverRemoveMarkdownMarkers: true,
        serverCustomRemovalMode: 'exact',
        textReplacements: '',
        serverCustomExactRemovals: '',
        serverCustomRegexRemovals: '',
        serverBaseUrl: 'http://127.0.0.1:7860',
        autoRead: false,
        loopOnEnd: true,
        autoScrollEnabled: true,
        idleArrowNavigation: true,
        promptHistoryNavEnabled: true,
        showPageOverlay: true,
        overlayPosition: null,
        showDiagnostics: true,
        debugLogging: false,
        hiddenTabPolicy: 'delay',
        autoPauseHiddenDelayMs: 5000,
        volumeBoostEnabled: true,
        volumeBoostLevel: 1.3,
        lowGapMode: true,
        enterToSendEnabled: true,
        globalPasteEnabled: true,
        regularPasteEnabled: true,
        regularAutoSend: false,
        regularAutoSendInInput: false,
        niceAutoPasteEnabled: true,
        niceAutoSend: false,
        copyButtonEnabled: true,
        smartCopyEnabled: true,
        smartCopyMode: 'selection-first',
        copyFormat: 'dialogue-plus-setup',
        clickStartSkipWords: 0,
        autoReadStartSkipChars: 0,
        autoReadStartSkipAmount: 0,
        autoReadStartSkipUnit: 'character',
        applyStartSkipToNavigationStarts: false,
        autoReadLoopCurrentMessage: false,
        doubleClickEditEnabled: true,
        autoCloseLimitWarning: true,
        limitWarningDelay: 1500,
        queueLookahead: 5,
        navFocusHoldMs: 800,
        navKeyupReadDelayMs: 150,
        navThrottleMs: 20,
        navArrowJumpSegments: 1,
        navCtrlJumpSegments: 5,
        speedStep: 0.2,
        scrollThrottleMs: 250,
        scrollEdgePadding: 80,
        loopWaitMs: 1200,
        waitForMoreMs: 8000,
        autoReadCooldownMs: 1500,
        autoReadStableMs: 800,
        autoReadMinParagraphs: 3,
        hotkeys: {
            activate: 'U',
            pauseResume: 'P',
            navNext: 'ArrowRight',
            navPrev: 'ArrowLeft',
            stop: 'Escape',
            boundaryStart: 'Home',
            boundaryEnd: 'End',
            sessionPause: 'Space',
            speedDown: '[',
            speedUp: ']',
            replay: 'R',
            loopToggle: 'L',
            autoScrollToggle: 'A'
        }
    };

    const PROFILE_DEFAULT_SETTINGS = {
        [PROFILE_CHATGPT]: { ...BASE_DEFAULT_SETTINGS },
        [PROFILE_LOCAL]: {
            ...BASE_DEFAULT_SETTINGS,
            autoRead: false,
            globalPasteEnabled: false,
            regularPasteEnabled: false,
            regularAutoSend: false,
            regularAutoSendInInput: false,
            niceAutoPasteEnabled: false,
            niceAutoSend: false,
            promptHistoryNavEnabled: false
        },
        [PROFILE_FILE]: {
            ...BASE_DEFAULT_SETTINGS,
            autoRead: false,
            globalPasteEnabled: false,
            regularPasteEnabled: false,
            regularAutoSend: false,
            regularAutoSendInInput: false,
            niceAutoPasteEnabled: false,
            niceAutoSend: false,
            promptHistoryNavEnabled: false
        }
    };
    // Only applies to sites already enabled in this build.
    PROFILE_DEFAULT_SETTINGS[PROFILE_OTHER] = {
        ...PROFILE_DEFAULT_SETTINGS[PROFILE_LOCAL],
        promptHistoryNavEnabled: false, enterToSendEnabled: false, doubleClickEditEnabled: false
    };

    function getProfileFromUrl(urlLike) {
        try {
            const url = new URL(urlLike || '');
            if (url.protocol === 'file:') return PROFILE_FILE;
            const host = (url.hostname || '').toLowerCase();
            if (host === 'chatgpt.com' || host === 'chat.openai.com') return PROFILE_CHATGPT;
            if (host === 'localhost' || host === '127.0.0.1') return PROFILE_LOCAL;
            if (url.protocol === 'https:' || url.protocol === 'http:') return PROFILE_OTHER;
        } catch (_error) {
            // Fall back to chatgpt defaults when URL parsing fails.
        }
        return PROFILE_CHATGPT;
    }

    function getCurrentProfile() {
        return getProfileFromUrl(window.location && window.location.href ? window.location.href : '');
    }

    function getProfileDefaults(profile) {
        return PROFILE_DEFAULT_SETTINGS[profile] || PROFILE_DEFAULT_SETTINGS[PROFILE_CHATGPT];
    }

    function pickLegacySettings(items) {
        const legacy = {};
        for (const key of Object.keys(BASE_DEFAULT_SETTINGS)) {
            if (Object.prototype.hasOwnProperty.call(items, key)) {
                legacy[key] = items[key];
            }
        }
        return legacy;
    }

    // Chrome exposes lastError only during a callback. Some implementations
    // return a Promise instead. Settle once, including on a synchronous throw.
    function checked(start, done) {
        let settled = false;
        function finish(ok, value) {
            if (settled) return;
            settled = true;
            done(ok, value);
        }
        try {
            const result = start(value => finish(!chrome.runtime?.lastError, value));
            result?.then?.(value => finish(true, value), () => finish(false));
        } catch (error) {
            if (settled) throw error;
            finish(false);
        }
    }

    // Start each read after the preceding write settles, even when the
    // requesting page closes. A confirmed error releases the next job.
    const writes = [];
    function writeProfiles(patches, done) {
        writes.push({patches, done});
        if (writes.length === 1) runNext();
    }

    function runNext() {
        const {patches, done} = writes[0];
        const install = typeof patches === 'function';
        const finish = ok => {
            if (!ok) console.warn('TTS profile save failed.');
            try { done(ok); }
            finally {
                writes.shift();
                if (writes.length) runNext();
            }
        };
        const query = install ? null : {[SETTINGS_STORAGE_KEY]: {}};
        checked(cb => chrome.storage.sync.get(query, cb), (ok, items) => {
            if (!ok || !items) return finish(false);
            const profiles = {...items[SETTINGS_STORAGE_KEY]};
            const updates = install ? patches(items) : patches;
            if (!updates || !Object.keys(updates).length) return finish(false);
            for (const [site, patch] of Object.entries(updates)) {
                if (!Object.hasOwn(PROFILE_DEFAULT_SETTINGS, site) || !patch ||
                    typeof patch !== 'object' || Array.isArray(patch)) return finish(false);
                const prior = profiles[site] || {};
                profiles[site] = {...prior, ...patch};
                if (patch.hotkeys) {
                    profiles[site].hotkeys = {...getProfileDefaults(site).hotkeys, ...prior.hotkeys, ...patch.hotkeys};
                }
            }
            checked(cb => chrome.storage.sync.set({[SETTINGS_STORAGE_KEY]:profiles}, cb), finish);
        });
    }

    function saveProfiles(patches, done) {
        checked(cb => chrome.runtime.sendMessage({action:'saveProfiles', patches}, cb),
            (ok, result) => done(ok && result?.ok === true));
    }

    // Overlay hotkeys and toggles can fire while an earlier save is pending.
    // Retain failed fields for explicit retry without replaying a newer edit.
    const pending = new Map();
    function persistProfileSetting(profile, key, value) {
        const site = profile || getCurrentProfile();
        const edit = { site, key, value };
        pending.set(site + '/' + key, edit);
        sendEdit(edit);
    }

    function sendEdit(edit) {
        const {site, key, value} = edit;
        edit.failed = false;
        saveProfiles({[site]:{[key]:value}}, ok => {
            if (pending.get(site + '/' + key) !== edit) return;
            if (ok) pending.delete(site + '/' + key);
            else edit.failed = true;
            let retry = document.getElementById('tts-retry-setting');
            if (![...pending.values()].some(item => item.failed)) {
                retry?.remove();
                return;
            }
            if (retry) return;
            retry = document.createElement('button');
            retry.id = 'tts-retry-setting';
            retry.dataset.ttsUi = 'true';
            retry.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:2147483647;color:CanvasText;background:Canvas;padding:8px;border:1px solid currentColor';
            retry.textContent = 'Settings save failed. Retry';
            retry.onclick = () => {
                retry.remove();
                for (const item of pending.values()) if (item.failed) sendEdit(item);
            };
            document.body.append(retry);
        });
    }

    function pendingSettings(profile) {
        return Object.fromEntries([...pending.values()].filter(edit => edit.site === profile)
            .map(edit => [edit.key, edit.value]));
    }

    // The browser preference belongs to extension surfaces only. Never
    // change the host document's theme when applying it to an overlay.
    function watchTheme(element, notify) {
        const media = window.matchMedia?.('(prefers-color-scheme: dark)');
        let selection = 'system', changed = false;
        function render() {
            const scheme = selection === 'system' ? (media?.matches ? 'dark' : 'light') : selection;
            element.dataset.scheme = scheme;
            element.style.colorScheme = scheme;
            notify?.(selection);
        }
        function apply(value) {
            selection = ['light','dark'].includes(value) ? value : 'system';
            render();
        }
        media?.addEventListener('change', () => { if (selection === 'system') render(); });
        chrome.storage.onChanged?.addListener((changes, area) => {
            if (area === 'local' && changes.ttsTheme) {
                changed = true;
                apply(changes.ttsTheme.newValue);
            }
        });
        render();
        checked(cb => chrome.storage.local.get({ttsTheme:'system'}, cb), (ok, data) => {
            if (!changed && ok) apply(data?.ttsTheme);
        });
        return apply;
    }

    globalThis.__TTSProfile = {
        watchTheme,
        checked, saveProfiles, writeProfiles, pendingSettings,
        SETTINGS_STORAGE_KEY,
        PROFILE_CHATGPT,
        PROFILE_LOCAL,
        PROFILE_FILE,
        PROFILE_OTHER,
        BASE_DEFAULT_SETTINGS,
        PROFILE_DEFAULT_SETTINGS,
        getProfileFromUrl,
        getCurrentProfile,
        getProfileDefaults,
        pickLegacySettings,
        persistProfileSetting
    };
})();
