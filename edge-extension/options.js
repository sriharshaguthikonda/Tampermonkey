document.addEventListener('DOMContentLoaded', () => {
    const SETTINGS_STORAGE_KEY = 'settingsByProfile';
    const OPTIONS_PROFILE_HINT_KEY = 'optionsPreferredProfile';
    const PROFILE_CHATGPT = 'chatgpt';
    const PROFILE_LOCAL = 'local';
    const PROFILE_FILE = 'file';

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
    let saveFeedbackTimer = null;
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
        return `${voice.name} - ${voice.lang}${suffix}${sourceSuffix}`;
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
            elements.voiceUri.value = '';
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

    function flashSaved(message = 'Saved') {
        elements.saveBtn.textContent = message;
        if (saveFeedbackTimer) clearTimeout(saveFeedbackTimer);
        saveFeedbackTimer = setTimeout(() => {
            elements.saveBtn.textContent = 'Save changes';
        }, 1200);
    }

    let loadSeq = 0;
    const pendingWrites = [];
    function loadProfile(profile) {
        const token = ++loadSeq;
        chrome.storage.sync.get(null, (items) => {
            const failed = chrome.runtime?.lastError;
            if (token !== loadSeq || profile !== currentProfile) return;
            if (failed) return flashSaved('Load failed');
            const settingsByProfile = (items[SETTINGS_STORAGE_KEY] && typeof items[SETTINGS_STORAGE_KEY] === 'object')
                ? items[SETTINGS_STORAGE_KEY]
                : {};
            const legacy = pickLegacySettings(items || {});
            const profileSettings = {
                ...getProfileDefaults(profile),
                ...(profile === PROFILE_CHATGPT ? legacy : {}),
                ...(settingsByProfile[profile] || {})
            };
            const pending = pendingWrites.slice().reverse().find(edit => edit.profile === profile);
            applySettingsToUI(pending ? pending.settings : profileSettings);
        });
    }

    // Snapshot the form before a profile switch. Serialize read/modify/write
    // so two quick saves cannot each replace the other's profile map.
    function saveSettings() {
        ++loadSeq;
        pendingWrites.push({profile: currentProfile, settings: collectSettings()});
        if (pendingWrites.length === 1) writeNextProfile();
    }

    function writeNextProfile() {
        const {profile, settings} = pendingWrites[0];
        const done = failed => {
            pendingWrites.shift();
            if (failed) flashSaved('Save failed');
            else if (profile === currentProfile && !pendingWrites.length) flashSaved();
            if (pendingWrites.length) writeNextProfile();
        };
        chrome.storage.sync.get({ [SETTINGS_STORAGE_KEY]: {} }, (items) => {
            if (chrome.runtime?.lastError) return done(true);
            const profiles = { ...items[SETTINGS_STORAGE_KEY] };
            profiles[profile] = { ...profiles[profile], ...settings };
            chrome.storage.sync.set({ [SETTINGS_STORAGE_KEY]: profiles }, () => done(!!chrome.runtime?.lastError));
        });
    }

    function flushPendingSave() {
        if (!saveTimer) return;
        clearTimeout(saveTimer);
        saveTimer = null;
        saveSettings();
    }

    function scheduleSave() {
        ++loadSeq;
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            saveTimer = null;
            saveSettings();
        }, 250);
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

    async function importSettingsFile(file) {
        try {
            const imported = JSON.parse(await file.text());
            if (imported.format !== 'tts-settings' || !isPlainObject(imported.settingsByProfile)) {
                throw new Error('Invalid settings file');
            }
            chrome.storage.sync.get({ [SETTINGS_STORAGE_KEY]: {} }, (items) => {
                if (chrome.runtime?.lastError) return flashSaved('Import failed');
                const existing = isPlainObject(items[SETTINGS_STORAGE_KEY])
                    ? items[SETTINGS_STORAGE_KEY]
                    : {};
                const next = { ...existing };
                [PROFILE_CHATGPT, PROFILE_LOCAL, PROFILE_FILE].forEach((profile) => {
                    if (!Object.prototype.hasOwnProperty.call(imported.settingsByProfile, profile)) return;
                    const filtered = filterImportedProfile(imported.settingsByProfile[profile]);
                    const existingProfile = isPlainObject(existing[profile]) ? existing[profile] : {};
                    next[profile] = {
                        ...getProfileDefaults(profile),
                        ...existingProfile,
                        ...filtered
                    };
                    if (filtered.hotkeys) {
                        next[profile].hotkeys = {
                            ...getProfileDefaults(profile).hotkeys,
                            ...(isPlainObject(existingProfile.hotkeys) ? existingProfile.hotkeys : {}),
                            ...filtered.hotkeys
                        };
                    }
                });
                chrome.storage.sync.set({ [SETTINGS_STORAGE_KEY]: next }, () => {
                    if (chrome.runtime?.lastError) return flashSaved('Import failed');
                    loadProfile(currentProfile);
                    flashSaved('Imported');
                });
            });
        } catch (_error) {
            flashSaved('Import failed');
        }
    }

    elements.settingsProfile.addEventListener('change', () => {
        flushPendingSave();
        currentProfile = normalizeProfile(elements.settingsProfile.value);
        chrome.storage.local.set({ [OPTIONS_PROFILE_HINT_KEY]: currentProfile });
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
        saveSettings();
    });

    elements.resetBtn.addEventListener('click', () => {
        applySettingsToUI(getProfileDefaults(currentProfile));
        saveSettings();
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
        chrome.storage.local.get({ [OPTIONS_PROFILE_HINT_KEY]: PROFILE_CHATGPT }, (items) => {
            initialized = true;
            if (loadSeq) return;
            currentProfile = normalizeProfile(items[OPTIONS_PROFILE_HINT_KEY]);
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

    const hydrateVoices = () => {
        const browserVoices = getVoicesFromBrowser();
        availableBrowserVoices = browserVoices;
        getServerVoices((serverVoices) => {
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
            if (initialized && !saveTimer && !pendingWrites.length) loadProfile(currentProfile);
        };
    }
    initializeProfileAndLoad();
});
