document.addEventListener('DOMContentLoaded', () => {
    const SETTINGS_STORAGE_KEY = 'settingsByProfile';
    const OPTIONS_PROFILE_HINT_KEY = 'optionsPreferredProfile';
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
        lowGapMode: false,
        serverPrecacheMode: false,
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
        enterToSendEnabled: true,
        globalPasteEnabled: true,
        regularPasteEnabled: true,
        regularAutoSend: false,
        regularAutoSendInInput: false,
        niceAutoPasteEnabled: true,
        niceAutoSend: false,
        copyButtonEnabled: true,
        doubleClickEditEnabled: true,
        autoReadStartSkipChars: 0,
        autoReadStartSkipAmount: 0,
        autoReadStartSkipUnit: 'character',
        applyStartSkipToNavigationStarts: false,
        autoReadLoopCurrentMessage: false,
        autoCloseLimitWarning: true,
        limitWarningDelay: 1500,
        queueLookahead: 3,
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

    const elements = {
        settingsProfile: document.getElementById('settingsProfile'),
        speechRate: document.getElementById('speechRate'),
        speechRateValue: document.getElementById('speechRateValue'),
        voiceUri: document.getElementById('voiceUri'),
        emojiVoiceMappings: document.getElementById('emojiVoiceMappings'),
        addEmojiVoiceMapping: document.getElementById('addEmojiVoiceMapping'),
        wordHighlight: document.getElementById('wordHighlight'),
        gapTrim: document.getElementById('gapTrim'),
        volumeBoostEnabled: document.getElementById('volumeBoostEnabled'),
        volumeBoostLevel: document.getElementById('volumeBoostLevel'),
        volumeBoostLevelValue: document.getElementById('volumeBoostLevelValue'),
        readUserMessages: document.getElementById('readUserMessages'),
        readReferences: document.getElementById('readReferences'),
        chatgptTextStyling: document.getElementById('chatgptTextStyling'),
        lowGapMode: document.getElementById('lowGapMode'),
        serverPrecacheMode: document.getElementById('serverPrecacheMode'),
        serverTextNormalizationEnabled: document.getElementById('serverTextNormalizationEnabled'),
        serverQuotePolicy: document.getElementById('serverQuotePolicy'),
        serverNormalizePunctuation: document.getElementById('serverNormalizePunctuation'),
        serverNormalizeWhitespace: document.getElementById('serverNormalizeWhitespace'),
        serverRemoveCitationMarkers: document.getElementById('serverRemoveCitationMarkers'),
        serverRemoveMarkdownMarkers: document.getElementById('serverRemoveMarkdownMarkers'),
        serverCustomRemovalMode: document.getElementById('serverCustomRemovalMode'),
        textReplacements: document.getElementById('textReplacements'),
        serverCustomExactRemovals: document.getElementById('serverCustomExactRemovals'),
        serverCustomRegexRemovals: document.getElementById('serverCustomRegexRemovals'),
        autoRead: document.getElementById('autoRead'),
        loopOnEnd: document.getElementById('loopOnEnd'),
        autoReadStartSkipAmount: document.getElementById('autoReadStartSkipAmount'),
        autoReadStartSkipUnit: document.getElementById('autoReadStartSkipUnit'),
        applyStartSkipToNavigationStarts: document.getElementById('applyStartSkipToNavigationStarts'),
        autoReadLoopCurrentMessage: document.getElementById('autoReadLoopCurrentMessage'),
        autoScrollEnabled: document.getElementById('autoScrollEnabled'),
        idleArrowNavigation: document.getElementById('idleArrowNavigation'),
        promptHistoryNavEnabled: document.getElementById('promptHistoryNavEnabled'),
        showPageOverlay: document.getElementById('showPageOverlay'),
        showDiagnostics: document.getElementById('showDiagnostics'),
        debugLogging: document.getElementById('debugLogging'),
        hiddenTabPolicy: document.getElementById('hiddenTabPolicy'),
        autoPauseHiddenDelayMs: document.getElementById('autoPauseHiddenDelayMs'),
        enterToSendEnabled: document.getElementById('enterToSendEnabled'),
        globalPasteEnabled: document.getElementById('globalPasteEnabled'),
        regularPasteEnabled: document.getElementById('regularPasteEnabled'),
        regularAutoSend: document.getElementById('regularAutoSend'),
        regularAutoSendInInput: document.getElementById('regularAutoSendInInput'),
        niceAutoPasteEnabled: document.getElementById('niceAutoPasteEnabled'),
        niceAutoSend: document.getElementById('niceAutoSend'),
        copyButtonEnabled: document.getElementById('copyButtonEnabled'),
        doubleClickEditEnabled: document.getElementById('doubleClickEditEnabled'),
        autoCloseLimitWarning: document.getElementById('autoCloseLimitWarning'),
        limitWarningDelay: document.getElementById('limitWarningDelay'),
        queueLookahead: document.getElementById('queueLookahead'),
        navFocusHoldMs: document.getElementById('navFocusHoldMs'),
        navKeyupReadDelayMs: document.getElementById('navKeyupReadDelayMs'),
        navThrottleMs: document.getElementById('navThrottleMs'),
        navArrowJumpSegments: document.getElementById('navArrowJumpSegments'),
        navCtrlJumpSegments: document.getElementById('navCtrlJumpSegments'),
        speedStep: document.getElementById('speedStep'),
        scrollThrottleMs: document.getElementById('scrollThrottleMs'),
        scrollEdgePadding: document.getElementById('scrollEdgePadding'),
        waitForMoreMs: document.getElementById('waitForMoreMs'),
        loopWaitMs: document.getElementById('loopWaitMs'),
        autoReadCooldownMs: document.getElementById('autoReadCooldownMs'),
        autoReadStableMs: document.getElementById('autoReadStableMs'),
        autoReadMinParagraphs: document.getElementById('autoReadMinParagraphs'),
        saveBtn: document.getElementById('saveBtn'),
        resetBtn: document.getElementById('resetBtn'),
        resetOverlayPositionBtn: document.getElementById('resetOverlayPositionBtn'),
        exportDiagnosticsBtn: document.getElementById('exportDiagnosticsBtn'),
        exportSettingsBtn: document.getElementById('exportSettingsBtn'),
        importSettingsBtn: document.getElementById('importSettingsBtn'),
        importSettingsFile: document.getElementById('importSettingsFile'),
        hotkeyActivate: document.getElementById('hotkeyActivate'),
        hotkeyPauseResume: document.getElementById('hotkeyPauseResume'),
        hotkeyNavNext: document.getElementById('hotkeyNavNext'),
        hotkeyNavPrev: document.getElementById('hotkeyNavPrev'),
        hotkeyStop: document.getElementById('hotkeyStop'),
        hotkeyBoundaryStart: document.getElementById('hotkeyBoundaryStart'),
        hotkeyBoundaryEnd: document.getElementById('hotkeyBoundaryEnd'),
        hotkeySessionPause: document.getElementById('hotkeySessionPause'),
        hotkeySpeedDown: document.getElementById('hotkeySpeedDown'),
        hotkeySpeedUp: document.getElementById('hotkeySpeedUp'),
        hotkeyReplay: document.getElementById('hotkeyReplay'),
        hotkeyLoopToggle: document.getElementById('hotkeyLoopToggle'),
        hotkeyAutoScrollToggle: document.getElementById('hotkeyAutoScrollToggle')
    };

    const numberFields = [
        'speechRate',
        'volumeBoostLevel',
        'limitWarningDelay',
        'queueLookahead',
        'navFocusHoldMs',
        'navKeyupReadDelayMs',
        'navThrottleMs',
        'navArrowJumpSegments',
        'navCtrlJumpSegments',
        'speedStep',
        'scrollThrottleMs',
        'scrollEdgePadding',
        'waitForMoreMs',
        'loopWaitMs',
        'autoReadCooldownMs',
        'autoReadStableMs',
        'autoReadMinParagraphs',
        'autoReadStartSkipAmount',
        'autoPauseHiddenDelayMs'
    ];

    const hotkeyFields = {
        activate: 'hotkeyActivate',
        pauseResume: 'hotkeyPauseResume',
        navNext: 'hotkeyNavNext',
        navPrev: 'hotkeyNavPrev',
        stop: 'hotkeyStop',
        boundaryStart: 'hotkeyBoundaryStart',
        boundaryEnd: 'hotkeyBoundaryEnd',
        sessionPause: 'hotkeySessionPause',
        speedDown: 'hotkeySpeedDown',
        speedUp: 'hotkeySpeedUp',
        replay: 'hotkeyReplay',
        loopToggle: 'hotkeyLoopToggle',
        autoScrollToggle: 'hotkeyAutoScrollToggle'
    };

    let availableVoices = [];

    const toggleFields = [
        'wordHighlight',
        'gapTrim',
        'volumeBoostEnabled',
        'readUserMessages',
        'readReferences',
        'chatgptTextStyling',
        'lowGapMode',
        'serverPrecacheMode',
        'serverTextNormalizationEnabled',
        'serverNormalizePunctuation',
        'serverNormalizeWhitespace',
        'serverRemoveCitationMarkers',
        'serverRemoveMarkdownMarkers',
        'autoRead',
        'loopOnEnd',
        'autoReadLoopCurrentMessage',
        'applyStartSkipToNavigationStarts',
        'autoScrollEnabled',
        'idleArrowNavigation',
        'promptHistoryNavEnabled',
        'showPageOverlay',
        'showDiagnostics',
        'debugLogging',
        'enterToSendEnabled',
        'globalPasteEnabled',
        'regularPasteEnabled',
        'regularAutoSend',
        'regularAutoSendInInput',
        'niceAutoPasteEnabled',
        'niceAutoSend',
        'copyButtonEnabled',
        'doubleClickEditEnabled',
        'autoCloseLimitWarning'
    ];

    let saveTimer = null;
    let currentProfile = PROFILE_CHATGPT;
    let currentOverlayPosition = null;
    let availableBrowserVoices = [];
    let currentEmojiVoiceMappings = [];
    const SPEAKER_EMOJI_REGEX = /^\s*((?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*))/u;

    function getProfileDefaults(profile) {
        return PROFILE_DEFAULT_SETTINGS[profile] || PROFILE_DEFAULT_SETTINGS[PROFILE_CHATGPT];
    }

    function normalizeProfile(profile) {
        if (profile === PROFILE_LOCAL) return PROFILE_LOCAL;
        if (profile === PROFILE_FILE) return PROFILE_FILE;
        if (profile === PROFILE_OTHER) return PROFILE_OTHER;
        return PROFILE_CHATGPT;
    }

    function normalizeQuotePolicy(value) {
        const next = typeof value === 'string' ? value.trim().toLowerCase() : '';
        if (next === 'keep' || next === 'normalize' || next === 'strip') return next;
        return 'strip';
    }

    function normalizeRemovalMode(value) {
        const next = typeof value === 'string' ? value.trim().toLowerCase() : '';
        if (next === 'exact' || next === 'regex' || next === 'both') return next;
        return 'exact';
    }

    function normalizeSkipUnit(value) {
        const next = typeof value === 'string' ? value.trim().toLowerCase() : '';
        if (next === 'character' || next === 'grapheme' || next === 'word' || next === 'sentence') return next;
        return 'character';
    }

    function normalizeMultilineValue(value) {
        if (typeof value !== 'string') return '';
        return value.replace(/\r\n/g, '\n').trim();
    }

    function normalizeHotkeys(value, defaults) {
        const source = value && typeof value === 'object' ? value : {};
        const fallback = defaults && typeof defaults === 'object' ? defaults : {};
        const next = {};
        Object.keys(hotkeyFields).forEach((key) => {
            next[key] = typeof source[key] === 'string'
                ? source[key].trim()
                : String(fallback[key] || '');
        });
        return next;
    }

    function extractLeadingSpeakerEmoji(value) {
        if (typeof value !== 'string') return '';
        const match = value.trim().match(SPEAKER_EMOJI_REGEX);
        return match ? match[1] : '';
    }

    function normalizeEmojiVoiceMappings(mappings) {
        if (!Array.isArray(mappings)) return [];

        const normalized = [];
        for (const mapping of mappings) {
            const emoji = extractLeadingSpeakerEmoji(mapping && mapping.emoji ? String(mapping.emoji) : '');
            if (!emoji) continue;

            normalized.push({
                emoji,
                voiceUri: typeof mapping?.voiceUri === 'string' ? mapping.voiceUri : ''
            });
        }

        return normalized;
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

    function updateSpeechRateValue(rate) {
        const display = Number.isFinite(rate) ? rate.toFixed(1) : getProfileDefaults(currentProfile).speechRate.toFixed(1);
        elements.speechRateValue.textContent = `${display}x`;
    }

    function updateVolumeBoostValue(level) {
        const display = Number.isFinite(level) ? level.toFixed(1) : getProfileDefaults(currentProfile).volumeBoostLevel.toFixed(1);
        elements.volumeBoostLevelValue.textContent = `${display}x`;
    }

    function formatVoiceLabel(voice) {
        const suffix = voice.default ? ' (Default)' : '';
        const sourceSuffix = voice && voice.source === 'server' ? ' [Server]' : '';
        return `${voice.name}${voice.lang ? ' - ' + voice.lang : ''}${suffix}${sourceSuffix}`;
    }

    function getVoicesFromBrowser() {
        if (!window.speechSynthesis || typeof window.speechSynthesis.getVoices !== 'function') {
            return [];
        }
        return window.speechSynthesis.getVoices().map((voice) => ({
            name: voice.name,
            lang: voice.lang,
            default: Boolean(voice.default),
            voiceURI: voice.voiceURI,
            source: 'browser'
        }));
    }

    function getServerVoices(callback) {
        if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
            callback([]);
            return;
        }
        chrome.runtime.sendMessage({ action: 'getServerVoices' }, (response) => {
            if (chrome.runtime.lastError || !response || !Array.isArray(response.voices)) {
                callback([]);
                return;
            }
            callback(response.voices);
        });
    }

    function updateVoiceSelect(voices, selectedVoiceUri = '') {
        if (!elements.voiceUri) return;
        const normalizedVoices = Array.isArray(voices) ? voices : [];
        const nextSignature = JSON.stringify(normalizedVoices.map(v => [v.voiceURI, v.name, v.lang, v.default]));
        const currentSignature = JSON.stringify(availableVoices.map(v => [v.voiceURI, v.name, v.lang, v.default]));
        const shouldRebuild = nextSignature !== currentSignature || elements.voiceUri.options.length <= 1;

        if (shouldRebuild) {
            availableVoices = normalizedVoices;
            elements.voiceUri.innerHTML = '';
            const autoOption = document.createElement('option');
            autoOption.value = '';
            autoOption.textContent = 'Auto voice';
            elements.voiceUri.appendChild(autoOption);
            normalizedVoices.forEach((voice) => {
                const option = document.createElement('option');
                option.value = voice.voiceURI;
                option.textContent = formatVoiceLabel(voice);
                elements.voiceUri.appendChild(option);
            });
        }

        const desired = typeof selectedVoiceUri === 'string' ? selectedVoiceUri : '';
        if (elements.voiceUri.value !== desired) {
            elements.voiceUri.value = desired;
        }
        if (elements.voiceUri.value !== desired) {
            if (desired.startsWith('server:custom/')) {
                elements.voiceUri.add(new Option('Unavailable server · choose a voice', desired, false, true));
            } else elements.voiceUri.value = '';
        }
    }

    function createEmojiVoiceSelect(selectedVoiceUri = '') {
        const select = document.createElement('select');
        select.className = 'emoji-voice-select';

        const defaultOption = document.createElement('option');
        defaultOption.value = '';
        defaultOption.textContent = 'Use global voice';
        select.appendChild(defaultOption);

        if (selectedVoiceUri && !availableBrowserVoices.some((voice) => voice.voiceURI === selectedVoiceUri)) {
            const unavailableOption = document.createElement('option');
            unavailableOption.value = selectedVoiceUri;
            unavailableOption.textContent = 'Unavailable voice';
            select.appendChild(unavailableOption);
        }

        availableBrowserVoices.forEach((voice) => {
            const option = document.createElement('option');
            option.value = voice.voiceURI;
            option.textContent = formatVoiceLabel(voice);
            select.appendChild(option);
        });

        select.value = typeof selectedVoiceUri === 'string' ? selectedVoiceUri : '';
        return select;
    }

    function renderEmojiVoiceMappings() {
        if (!elements.emojiVoiceMappings) return;

        elements.emojiVoiceMappings.innerHTML = '';
        if (!currentEmojiVoiceMappings.length) {
            const emptyState = document.createElement('div');
            emptyState.className = 'emoji-voice-empty';
            emptyState.textContent = 'No emoji voice rules yet.';
            elements.emojiVoiceMappings.appendChild(emptyState);
            return;
        }

        currentEmojiVoiceMappings.forEach((mapping, index) => {
            const row = document.createElement('div');
            row.className = 'emoji-voice-row';

            const emojiInput = document.createElement('input');
            emojiInput.type = 'text';
            emojiInput.className = 'emoji-voice-input';
            emojiInput.placeholder = '👨‍⚕️';
            emojiInput.value = mapping.emoji || '';
            emojiInput.maxLength = 16;
            emojiInput.addEventListener('change', (event) => {
                currentEmojiVoiceMappings[index] = {
                    ...(currentEmojiVoiceMappings[index] || { emoji: '', voiceUri: '' }),
                    emoji: extractLeadingSpeakerEmoji(event.target.value),
                    voiceUri: currentEmojiVoiceMappings[index]?.voiceUri || ''
                };
                renderEmojiVoiceMappings();
                scheduleSave();
            });

            const voiceSelect = createEmojiVoiceSelect(mapping.voiceUri || '');
            voiceSelect.addEventListener('change', (event) => {
                currentEmojiVoiceMappings[index] = {
                    ...(currentEmojiVoiceMappings[index] || { emoji: '', voiceUri: '' }),
                    emoji: currentEmojiVoiceMappings[index]?.emoji || '',
                    voiceUri: event.target.value || ''
                };
                scheduleSave();
            });

            const removeButton = document.createElement('button');
            removeButton.type = 'button';
            removeButton.className = 'button secondary emoji-voice-remove';
            removeButton.textContent = 'Remove';
            removeButton.addEventListener('click', () => {
                currentEmojiVoiceMappings.splice(index, 1);
                renderEmojiVoiceMappings();
                scheduleSave();
            });

            row.appendChild(emojiInput);
            row.appendChild(voiceSelect);
            row.appendChild(removeButton);
            elements.emojiVoiceMappings.appendChild(row);
        });
    }

    function coerceNumber(el, fallback) {
        const raw = Number(el.value);
        if (!Number.isFinite(raw)) return fallback;
        const min = el.min !== '' ? Number(el.min) : null;
        const max = el.max !== '' ? Number(el.max) : null;
        let value = raw;
        if (Number.isFinite(min)) value = Math.max(value, min);
        if (Number.isFinite(max)) value = Math.min(value, max);
        return value;
    }

    function applySettingsToUI(settings) {
        const merged = { ...getProfileDefaults(currentProfile), ...settings };
        currentOverlayPosition = merged.overlayPosition ?? null;
        currentEmojiVoiceMappings = Array.isArray(merged.emojiVoiceMappings)
            ? merged.emojiVoiceMappings.map((mapping) => ({
                emoji: typeof mapping?.emoji === 'string' ? mapping.emoji : '',
                voiceUri: typeof mapping?.voiceUri === 'string' ? mapping.voiceUri : ''
            }))
            : [];

        elements.speechRate.value = merged.speechRate;
        updateSpeechRateValue(Number(merged.speechRate));
        updateVoiceSelect(availableVoices, merged.voiceUri);
        renderEmojiVoiceMappings();
        elements.volumeBoostLevel.value = merged.volumeBoostLevel;
        updateVolumeBoostValue(Number(merged.volumeBoostLevel));
        elements.serverQuotePolicy.value = normalizeQuotePolicy(merged.serverQuotePolicy);
        elements.serverCustomRemovalMode.value = normalizeRemovalMode(merged.serverCustomRemovalMode);
        elements.textReplacements.value = typeof merged.textReplacements === 'string' ? merged.textReplacements : '';
        elements.serverCustomExactRemovals.value = typeof merged.serverCustomExactRemovals === 'string'
            ? merged.serverCustomExactRemovals
            : '';
        elements.serverCustomRegexRemovals.value = typeof merged.serverCustomRegexRemovals === 'string'
            ? merged.serverCustomRegexRemovals
            : '';
        if (elements.autoReadStartSkipUnit) {
            elements.autoReadStartSkipUnit.value = normalizeSkipUnit(merged.autoReadStartSkipUnit);
        }

        toggleFields.forEach((key) => {
            if (elements[key]) elements[key].checked = Boolean(merged[key]);
        });
        if (elements.hiddenTabPolicy) {
            elements.hiddenTabPolicy.value = String(merged.hiddenTabPolicy || 'delay');
            elements.autoPauseHiddenDelayMs.disabled = elements.hiddenTabPolicy.value !== 'delay';
        }

        numberFields.forEach((key) => {
            if (key === 'speechRate' || key === 'volumeBoostLevel') return;
            if (elements[key]) elements[key].value = merged[key];
        });

        const mergedHotkeys = normalizeHotkeys(merged.hotkeys, getProfileDefaults(currentProfile).hotkeys);
        Object.entries(hotkeyFields).forEach(([key, elementKey]) => {
            if (elements[elementKey]) elements[elementKey].value = mergedHotkeys[key];
        });
    }

    function collectSettings() {
        const defaults = getProfileDefaults(currentProfile);
        const settings = {};

        settings.speechRate = coerceNumber(elements.speechRate, defaults.speechRate);
        settings.voiceUri = elements.voiceUri.value || '';
        settings.emojiVoiceMappings = normalizeEmojiVoiceMappings(currentEmojiVoiceMappings);
        settings.hiddenTabPolicy = String(elements.hiddenTabPolicy.value || defaults.hiddenTabPolicy || 'delay');
        settings.serverQuotePolicy = normalizeQuotePolicy(elements.serverQuotePolicy.value || defaults.serverQuotePolicy);
        settings.serverCustomRemovalMode = normalizeRemovalMode(elements.serverCustomRemovalMode.value || defaults.serverCustomRemovalMode);
        settings.textReplacements = normalizeMultilineValue(elements.textReplacements.value);
        settings.serverCustomExactRemovals = normalizeMultilineValue(elements.serverCustomExactRemovals.value);
        settings.serverCustomRegexRemovals = normalizeMultilineValue(elements.serverCustomRegexRemovals.value);
        settings.autoReadStartSkipUnit = normalizeSkipUnit(elements.autoReadStartSkipUnit.value || defaults.autoReadStartSkipUnit);

        toggleFields.forEach((key) => {
            settings[key] = Boolean(elements[key].checked);
        });

        numberFields.forEach((key) => {
            if (key === 'speechRate') return;
            settings[key] = coerceNumber(elements[key], defaults[key]);
        });
        settings.hotkeys = {};
        Object.entries(hotkeyFields).forEach(([key, elementKey]) => {
            settings.hotkeys[key] = elements[elementKey] ? elements[elementKey].value.trim() : '';
        });
        settings.overlayPosition = currentOverlayPosition;

        return settings;
    }

    const { checked, saveProfiles } = window.__TTSProfile;
    const drafts = new Map();
    let loadSeq = 0;
    let formSnapshot = {};
    let loadFailed = false;

    function flashSaved(message) {
        elements.saveBtn.textContent = message;
        elements.saveBtn.dataset.failed = String(/fail/i.test(message));
    }

    const localEdits = new Map();
    const mode = document.getElementById('overlayMode');
    const modes = ['auto','open','closed'];
    const modeKey = () => 'ttsOverlayMode:' + currentProfile;
    let modeRead = 0;
    const themeButtons = document.querySelectorAll('.themes button');
    function selectTheme(value) {
        for (const button of themeButtons) {
            button.setAttribute('aria-pressed', String(button.dataset.theme === value));
        }
    }
    const applyTheme = window.__TTSProfile.watchTheme(document.documentElement, value => {
        selectTheme(localEdits.get('ttsTheme')?.value || value);
    });

    function loadMode() {
        const token = ++modeRead;
        const key = modeKey();
        mode.disabled = true;
        checked(cb => chrome.storage.local.get({[key]:'auto'}, cb), (ok, data) => {
            if (token !== modeRead || key !== modeKey()) return;
            const value = localEdits.get(key)?.value || (ok && data?.[key]);
            mode.value = modes.includes(value) ? value : 'auto';
            mode.disabled = false;
        });
    }
    function saveLocal(key, value) {
        const edit = {value};
        localEdits.set(key, edit);
        reportProfile();
        checked(cb => chrome.storage.local.set({[key]:value}, cb), ok => {
            if (localEdits.get(key) !== edit) return;
            if (ok) localEdits.delete(key);
            else edit.failed = true;
            reportProfile();
        });
    }
    for (const button of themeButtons) {
        button.addEventListener('click', () => {
            const value = button.dataset.theme;
            saveLocal('ttsTheme', value);
            applyTheme(value);
        });
    }
    mode.addEventListener('change', () => saveLocal(modeKey(), mode.value));
    chrome.storage.onChanged?.addListener((changes, area) => {
        if (area !== 'local') return;
        const key = modeKey();
        if (changes[key] && !localEdits.has(key)) {
            ++modeRead;
            mode.disabled = false;
            const value = changes[key].newValue;
            mode.value = modes.includes(value) ? value : 'auto';
        }
    });

    let sharedStatus = '';
    let failedImport = null;
    let importing = false;
    function reportProfile() {
        const edits = [...localEdits.values(), ...[...drafts.values()].flatMap(fields => [...fields.values()])];
        if (loadFailed) flashSaved('Load failed · Retry');
        else if (failedImport) flashSaved('Import failed · Retry');
        else if (edits.some(edit => edit.failed)) flashSaved('Save failed · Retry');
        else if (sharedStatus && sharedStatus !== 'Saving…') flashSaved(sharedStatus);
        else if (importing) flashSaved('Importing…');
        else if (sharedStatus || edits.length || saveTimer) flashSaved('Saving…');
        else flashSaved('Saved');
    }
    document.addEventListener('tts-shared-status', event => {
        if (sharedStatus === event.detail) return;
        sharedStatus = event.detail;
        reportProfile();
    });

    function makePatch(entries) {
        const patch = {};
        for (const [key, edit] of entries) {
            if (key.startsWith('hotkeys.')) (patch.hotkeys ??= {})[key.slice(8)] = edit.value;
            else patch[key] = edit.value;
        }
        return patch;
    }

    function lockProfile(locked) {
        for (const field of document.querySelectorAll('.field, #resetBtn, #resetOverlayPositionBtn')) {
            field.inert = locked;
        }
    }

    function loadProfile(profile, successMessage) {
        const token = ++loadSeq;
        loadFailed = false;
        lockProfile(true);
        loadMode();
        flashSaved('Loading…');
        checked(cb => chrome.storage.sync.get(null, cb), (ok, items) => {
            if (token !== loadSeq || profile !== currentProfile) return;
            loadFailed = !ok || !items;
            const saved = items?.[SETTINGS_STORAGE_KEY]?.[profile] || {};
            const settings = {
                ...getProfileDefaults(profile),
                ...(profile === PROFILE_CHATGPT ? pickLegacySettings(items || {}) : {}),
                ...saved
            };
            lockProfile(loadFailed);
            const fields = drafts.get(profile);
            const patch = fields && makePatch(fields);
            if (patch?.hotkeys) settings.hotkeys = {...settings.hotkeys, ...patch.hotkeys};
            applySettingsToUI({...settings, ...patch, hotkeys:settings.hotkeys});
            formSnapshot = collectSettings();
            if (successMessage && !loadFailed && !drafts.size && !sharedStatus) flashSaved(successMessage);
            else reportProfile();
        });
    }

    // Only send edits. A form may be older than a popup, overlay or second
    // Options page. In particular never replace unrelated shortcuts on save.
    function captureEdit(reset = false) {
        if (loadFailed) return;
        ++loadSeq;
        const settings = collectSettings();
        const fields = drafts.get(currentProfile) || new Map();
        for (const [key, value] of Object.entries(settings)) {
            if (!reset && JSON.stringify(value) === JSON.stringify(formSnapshot[key])) continue;
            if (key === 'hotkeys') {
                for (const [action, shortcut] of Object.entries(value)) {
                    if (reset || shortcut !== formSnapshot.hotkeys?.[action]) {
                        fields.set('hotkeys.' + action, {value: shortcut});
                    }
                }
            } else fields.set(key, {value});
        }
        formSnapshot = settings;
        if (fields.size) {
            // A new edit supersedes a failed import. Never retry over it.
            failedImport = null;
            drafts.set(currentProfile, fields);
        }
    }

    function sendDraft(profile, retry) {
        const fields = drafts.get(profile);
        if (!fields) return;
        const batch = [...fields].filter(([, edit]) => !edit.saving && (retry || !edit.failed));
        if (!batch.length) return;
        for (const [, edit] of batch) {
            edit.saving = true;
            edit.failed = false;
        }
        reportProfile();
        saveProfiles({[profile]:makePatch(batch)}, ok => {
            // Acknowledgements own only fields that have not been edited again.
            for (const [key, edit] of batch) {
                if (fields.get(key) !== edit) continue;
                if (ok) fields.delete(key);
                else {
                    edit.saving = false;
                    edit.failed = true;
                }
            }
            if (!fields.size && drafts.get(profile) === fields) drafts.delete(profile);
            reportProfile();
        });
    }

    function saveSettings(reset = false) {
        clearTimeout(saveTimer);
        saveTimer = null;
        captureEdit(reset);
        sendDraft(currentProfile, false);
        reportProfile();
    }

    function flushPendingSave() {
        if (saveTimer) saveSettings();
    }

    function scheduleSave() {
        captureEdit();
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => saveSettings(), 250);
        reportProfile();
    }

    function readDiagnosticsBuffer(callback) {
        const key = 'ttsDiagnosticsBuffer';
        const localFallback = () => {
            chrome.storage.local.get({ [key]: { env: {}, entries: [] } }, (items) => {
                callback(items[key] || { env: {}, entries: [] });
            });
        };
        if (!chrome.storage.session) {
            localFallback();
            return;
        }
        chrome.storage.session.get({ [key]: null }, (items) => {
            if (items && items[key]) {
                callback(items[key]);
                return;
            }
            localFallback();
        });
    }

    function exportDiagnosticsJson() {
        readDiagnosticsBuffer((payload) => {
            const exported = {
                env: payload && payload.env ? payload.env : {},
                entries: Array.isArray(payload && payload.entries) ? payload.entries : []
            };
            const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `tts-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 0);
        });
    }

    function isPlainObject(value) {
        if (!value || typeof value !== 'object') return false;
        const prototype = Object.getPrototypeOf(value);
        if (prototype === null) return true;
        const constructor = Object.prototype.hasOwnProperty.call(prototype, 'constructor') && prototype.constructor;
        return typeof constructor === 'function'
            && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
    }

    function sanitizeJsonValue(value) {
        if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        if (Array.isArray(value)) {
            return value
                .map(sanitizeJsonValue)
                .filter(item => item !== undefined);
        }
        if (!isPlainObject(value)) return undefined;
        const next = {};
        Object.entries(value).forEach(([key, item]) => {
            const sanitized = sanitizeJsonValue(item);
            if (sanitized !== undefined) next[key] = sanitized;
        });
        return next;
    }

    function exportSettingsJson() {
        chrome.storage.sync.get({ [SETTINGS_STORAGE_KEY]: {} }, (items) => {
            if (chrome.runtime?.lastError) return flashSaved('Export failed');
            const settingsByProfile = sanitizeJsonValue(items[SETTINGS_STORAGE_KEY]);
            const exported = {
                format: 'tts-settings',
                version: 1,
                settingsByProfile: isPlainObject(settingsByProfile) ? settingsByProfile : {}
            };
            const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `tts-settings-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 0);
        });
    }

    function filterImportedProfile(settings) {
        if (!isPlainObject(settings)) return {};
        const filtered = {};
        Object.entries(settings).forEach(([key, value]) => {
            if (key === 'voiceUri' && typeof value === 'string' && value.startsWith('server:custom/')) return;
            if (!Object.prototype.hasOwnProperty.call(BASE_DEFAULT_SETTINGS, key)) return;
            const defaultValue = BASE_DEFAULT_SETTINGS[key];
            if (key === 'hotkeys') {
                if (!isPlainObject(value)) return;
                filtered.hotkeys = {};
                Object.keys(BASE_DEFAULT_SETTINGS.hotkeys).forEach((hotkey) => {
                    if (typeof value[hotkey] === 'string') filtered.hotkeys[hotkey] = value[hotkey];
                });
                return;
            }
            if (Array.isArray(defaultValue)) {
                if (Array.isArray(value)) filtered[key] = value;
                return;
            }
            if (defaultValue === null) {
                if (value === null || isPlainObject(value)) filtered[key] = value;
                return;
            }
            if (typeof value === typeof defaultValue) filtered[key] = value;
        });
        return filtered;
    }

    function applyImport(patches) {
        if (importing || drafts.size) return flashSaved('Finish pending saves before importing');
        failedImport = null;
        importing = true;
        lockProfile(true);
        elements.settingsProfile.disabled = true;
        reportProfile();
        saveProfiles(patches, ok => {
            importing = false;
            elements.settingsProfile.disabled = false;
            if (!ok) {
                failedImport = patches;
                lockProfile(loadFailed);
                return reportProfile();
            }
            loadProfile(currentProfile, 'Imported');
        });
    }

    async function importSettingsFile(file) {
        try {
            const imported = JSON.parse(await file.text());
            if (imported.format !== 'tts-settings' || !isPlainObject(imported.settingsByProfile)) {
                throw new Error('Invalid settings file');
            }
            const patches = {};
            for (const profile of [PROFILE_CHATGPT, PROFILE_LOCAL, PROFILE_FILE, PROFILE_OTHER]) {
                if (!Object.hasOwn(imported.settingsByProfile, profile)) continue;
                if (drafts.has(profile)) return flashSaved('Retry pending saves before importing');
                patches[profile] = filterImportedProfile(imported.settingsByProfile[profile]);
            }
            if (!Object.keys(patches).length) return flashSaved('Import failed');
            applyImport(patches);
        } catch (_error) {
            flashSaved('Import failed');
        }
    }

    elements.settingsProfile.addEventListener('change', () => {
        flushPendingSave();
        currentProfile = normalizeProfile(elements.settingsProfile.value);
        checked(cb => chrome.storage.local.set({[OPTIONS_PROFILE_HINT_KEY]: currentProfile}, cb),
            ok => { if (!ok) console.warn('Could not remember the selected site profile.'); });
        loadProfile(currentProfile);
    });

    elements.speechRate.addEventListener('input', () => {
        const rate = coerceNumber(elements.speechRate, getProfileDefaults(currentProfile).speechRate);
        updateSpeechRateValue(rate);
        scheduleSave();
    });
    elements.voiceUri.addEventListener('change', () => {
        scheduleSave();
    });
    if (elements.addEmojiVoiceMapping) {
        elements.addEmojiVoiceMapping.addEventListener('click', () => {
            currentEmojiVoiceMappings.push({ emoji: '', voiceUri: '' });
            renderEmojiVoiceMappings();
        });
    }

    elements.volumeBoostLevel.addEventListener('input', () => {
        const level = coerceNumber(elements.volumeBoostLevel, getProfileDefaults(currentProfile).volumeBoostLevel);
        updateVolumeBoostValue(level);
        scheduleSave();
    });

    toggleFields.forEach((key) => {
        elements[key].addEventListener('change', () => {
            scheduleSave();
        });
    });
    if (elements.hiddenTabPolicy) {
        elements.hiddenTabPolicy.addEventListener('change', () => {
            elements.autoPauseHiddenDelayMs.disabled = elements.hiddenTabPolicy.value !== 'delay';
            scheduleSave();
        });
    }

    elements.serverQuotePolicy.addEventListener('change', () => {
        scheduleSave();
    });
    elements.serverCustomRemovalMode.addEventListener('change', () => {
        scheduleSave();
    });
    elements.textReplacements.addEventListener('input', () => scheduleSave());
    elements.serverCustomExactRemovals.addEventListener('input', () => {
        scheduleSave();
    });
    elements.serverCustomRegexRemovals.addEventListener('input', () => {
        scheduleSave();
    });
    if (elements.autoReadStartSkipUnit) {
        elements.autoReadStartSkipUnit.addEventListener('change', () => {
            scheduleSave();
        });
    }

    numberFields.forEach((key) => {
        if (key === 'speechRate' || key === 'volumeBoostLevel') return;
        elements[key].addEventListener('input', () => {
            scheduleSave();
        });
    });

    Object.values(hotkeyFields).forEach((elementKey) => {
        if (!elements[elementKey]) return;
        elements[elementKey].addEventListener('input', () => {
            scheduleSave();
        });
    });

    elements.saveBtn.addEventListener('click', () => {
        if (loadFailed) loadProfile(currentProfile);
        else if (failedImport && !drafts.size) applyImport(failedImport);
        else {
            saveSettings();
            for (const profile of drafts.keys()) sendDraft(profile, true);
            for (const [key, edit] of localEdits) if (edit.failed) saveLocal(key, edit.value);
            document.dispatchEvent(new Event('tts-retry-shared'));
        }
    });

    elements.resetBtn.addEventListener('click', () => {
        applySettingsToUI(getProfileDefaults(currentProfile));
        saveSettings(true);
    });
    elements.resetOverlayPositionBtn.addEventListener('click', () => {
        currentOverlayPosition = null;
        saveSettings();
    });
    elements.exportDiagnosticsBtn.addEventListener('click', () => {
        exportDiagnosticsJson();
    });
    elements.exportSettingsBtn.addEventListener('click', () => {
        exportSettingsJson();
    });
    elements.importSettingsBtn.addEventListener('click', () => {
        elements.importSettingsFile.click();
    });
    elements.importSettingsFile.addEventListener('change', async () => {
        const file = elements.importSettingsFile.files && elements.importSettingsFile.files[0];
        if (file) await importSettingsFile(file);
        elements.importSettingsFile.value = '';
    });

    let initialized = false;
    function initializeProfileAndLoad() {
        checked(cb => chrome.storage.local.get({ [OPTIONS_PROFILE_HINT_KEY]: PROFILE_CHATGPT }, cb), (ok, items) => {
            initialized = true;
            if (loadSeq) return;
            currentProfile = normalizeProfile(ok && items?.[OPTIONS_PROFILE_HINT_KEY]);
            elements.settingsProfile.value = currentProfile;
            loadProfile(currentProfile);
        });
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            flushPendingSave();
        }
    });
    window.addEventListener('beforeunload', () => {
        flushPendingSave();
    });

    function setupNavigation() {
        const search = document.getElementById('settingsSearch');
        const clear = document.getElementById('clearSearch');
        const empty = document.getElementById('noResults');
        const count = document.getElementById('searchCount');
        const header = document.querySelector('.page-header');
        const jump = document.getElementById('jumpSection');
        const links = [...document.querySelectorAll('#toc a')];
        const sections = links.map(link => {
            const card = document.getElementById(link.hash.slice(1));
            const rows = [...card.querySelectorAll('.field, label.ttsp-row, .ttsp-info')];
            const option = new Option(link.textContent, link.hash);
            jump.add(option);
            return {card, link, rows, option};
        });
        const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        let offset = 0;
        let active;
        function track() {
            const shown = sections.filter(item => !item.card.hidden);
            const last = window.scrollY > 1 && window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
            const next = last ? shown.at(-1) :
                shown.filter(item => item.card.getBoundingClientRect().top <= offset + 12).at(-1) || shown[0];
            if (active === next) return;
            active?.link.removeAttribute('aria-current');
            active = next;
            if (!next) return;
            next.link.setAttribute('aria-current', 'location');
            jump.value = next.link.hash;
            const nav = next.link.parentElement;
            if (nav.scrollHeight > nav.clientHeight + 1) {
                const top = next.link.offsetTop;
                if (top < nav.scrollTop || top + next.link.offsetHeight > nav.scrollTop + nav.clientHeight) {
                    nav.scrollTop = top - nav.clientHeight / 2;
                }
            }
        }
        function measure() {
            offset = getComputedStyle(header).position === 'sticky' ? header.offsetHeight + 16 : 8;
            document.documentElement.style.setProperty('--header-offset', offset + 'px');
            track();
        }
        window.addEventListener('scroll', track, {passive:true});
        window.addEventListener('resize', measure);
        if (window.ResizeObserver) {
            const observer = new ResizeObserver(measure);
            observer.observe(header);
            observer.observe(document.querySelector('main'));
        }
        for (const {link, card} of sections) {
            link.addEventListener('click', event => {
                if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                measure();
                card.querySelector('h2').focus({preventScroll:true});
                card.scrollIntoView({block:'start', behavior:reduce() ? 'instant' : 'smooth'});
            });
        }
        jump.addEventListener('change', () => sections.find(item => item.link.hash === jump.value)?.link.click());
        const normalize = value => value.toLowerCase().replace(/[-_]/g, ' ');
        function filter() {
            const terms = normalize(search.value).trim().split(/\s+/).filter(Boolean);
            const searching = terms.length > 0;
            let matches = 0;
            for (const {card, link, rows, option} of sections) {
                const context = card.querySelector('h2').textContent + ' ' +
                    (card.querySelector(':scope > .note')?.textContent || '');
                for (const row of rows) {
                    const group = row.closest('.more');
                    // Index labels and choices, never editable text or the live reading list.
                    const text = normalize([context, group?.querySelector('h3')?.textContent, row.dataset.aliases, group?.dataset.aliases, row.textContent,
                        row.querySelector('input, select, textarea')?.id].join(' '));
                    row.hidden = !terms.every(term => text.includes(term));
                    if (!row.hidden) ++matches;
                }
                // A server preset only makes sense with its endpoint, test and save controls.
                if (card.id === 'servers' && rows.some(row => !row.hidden)) {
                    for (const row of rows) row.hidden = false;
                }
                for (const group of card.querySelectorAll('.more')) {
                    group.hidden = searching && !rows.some(row => !row.hidden && group.contains(row));
                }
                card.hidden = link.hidden = option.hidden = searching && rows.every(row => row.hidden);
            }
            jump.hidden = searching && !matches;
            clear.hidden = !searching;
            empty.hidden = !searching || matches !== 0;
            count.textContent = searching && matches ? matches + (matches === 1 ? ' match' : ' matches') : '';
            if (window.scrollY) window.scrollTo(0, 0);
            track();
        }
        function reset() {
            search.value = '';
            filter();
            search.focus();
        }
        document.addEventListener('keydown', event => {
            if ((!event.ctrlKey && !event.metaKey) || event.shiftKey || event.altKey ||
                event.isComposing || event.key.toLowerCase() !== 'f') return;
            event.preventDefault();
            search.focus();
            search.select();
        }, true);
        search.addEventListener('input', filter);
        search.addEventListener('keydown', e => {
            if (e.key === 'Escape' && search.value) {
                e.preventDefault();
                reset();
            }
        });
        clear.addEventListener('click', reset);
        empty.querySelector('button').addEventListener('click', reset);
        measure();
        if (location.hash === '#search') search.focus();
    }

    setupNavigation();

    let hydration = 0;
    const hydrateVoices = () => {
        const generation = ++hydration;
        const browserVoices = getVoicesFromBrowser();
        availableBrowserVoices = browserVoices;
        getServerVoices((serverVoices) => {
            if (generation !== hydration) return;
            const mergedVoices = [...browserVoices, ...(Array.isArray(serverVoices) ? serverVoices : [])];
            if (mergedVoices.length) {
                updateVoiceSelect(mergedVoices, elements.voiceUri.value || '');
            }
            renderEmojiVoiceMappings();
        });
    };
    hydrateVoices();
    if (window.speechSynthesis) {
        window.speechSynthesis.onvoiceschanged = () => {
            hydrateVoices();
            if (initialized && !importing && !saveTimer && !drafts.has(currentProfile)) loadProfile(currentProfile);
        };
    }
    chrome.storage.onChanged?.addListener((changes, area) => {
        if (area === 'local' && changes.ttsServerChange) hydrateVoices();
        if (importing || area !== 'sync' || !changes[SETTINGS_STORAGE_KEY] || drafts.has(currentProfile)) return;
        if (document.activeElement?.matches('input, textarea, select')) return;
        loadProfile(currentProfile);
    });
    lockProfile(true);
    initializeProfileAndLoad();
}, {once:true});
