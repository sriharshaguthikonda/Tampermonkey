# Options control inventory

The baseline before #32 is 8de2fae. The original 84 settings and the new text replacement field each have a unique ID. Other websites inherits the Local defaults with prompt history, Enter to send and double-click editing off. It applies only where this build already has a reader content script. The 13 keyboard bindings keep their original actions. Run `node test_options_settings_transfer.js` to compare the IDs and defaults below against the actual settings document.

## Site profiles

Each setting uses `settingsByProfile[site]` in sync storage. A single value applies to all sites. Two values give ChatGPT first, then localhost and local files. The worker supplies installation values. Options supplies reset values. An em dash means the worker did not supply a value. Existing differences are intentional to preserve for this layout change. No settings migration runs.

| Existing ID | Key | Install | Reset | Related control or condition |
| --- | --- | --- | --- | --- |
| speechRate | speechRate | 1.5 | 5 |  |
| voiceUri | voiceUri | — | "" |  |
| emojiVoiceMappings | emojiVoiceMappings | — | [] | browser voice |
| wordHighlight | wordHighlight | true | true |  |
| gapTrim | gapTrim | true | true |  |
| lowGapMode | lowGapMode | false | false |  |
| serverPrecacheMode | serverPrecacheMode | false | false | server voice |
| volumeBoostEnabled | volumeBoostEnabled | true | true |  |
| volumeBoostLevel | volumeBoostLevel | 1.3 | 1.3 | volumeBoostEnabled |
| serverTextNormalizationEnabled | serverTextNormalizationEnabled | true | true |  |
| serverQuotePolicy | serverQuotePolicy | "strip" | "strip" | serverTextNormalizationEnabled |
| serverNormalizePunctuation | serverNormalizePunctuation | true | true | serverTextNormalizationEnabled |
| serverNormalizeWhitespace | serverNormalizeWhitespace | true | true | serverTextNormalizationEnabled |
| serverRemoveCitationMarkers | serverRemoveCitationMarkers | true | true | serverTextNormalizationEnabled |
| serverRemoveMarkdownMarkers | serverRemoveMarkdownMarkers | true | true | serverTextNormalizationEnabled |
| textReplacements | textReplacements | "" | "" | Browser and server, literal FROM => TO |
| serverCustomRemovalMode | serverCustomRemovalMode | "exact" | "exact" |  |
| serverCustomExactRemovals | serverCustomExactRemovals | "" | "" | serverCustomRemovalMode |
| serverCustomRegexRemovals | serverCustomRegexRemovals | "" | "" | serverCustomRemovalMode |
| autoRead | autoRead | false | false |  |
| readUserMessages | readUserMessages | false | false |  |
| readReferences | readReferences | false | false |  |
| chatgptTextStyling | chatgptTextStyling | false | false |  |
| loopOnEnd | loopOnEnd | true | true |  |
| autoReadLoopCurrentMessage | autoReadLoopCurrentMessage | false | false | loopOnEnd |
| autoReadStartSkipAmount | autoReadStartSkipAmount | 0 | 0 | autoReadStartSkipUnit |
| autoReadStartSkipUnit | autoReadStartSkipUnit | "character" | "character" |  |
| applyStartSkipToNavigationStarts | applyStartSkipToNavigationStarts | false | false | autoReadStartSkipAmount |
| autoScrollEnabled | autoScrollEnabled | true | true |  |
| idleArrowNavigation | idleArrowNavigation | — | true |  |
| promptHistoryNavEnabled | promptHistoryNavEnabled | — | true / false |  |
| showPageOverlay | showPageOverlay | true | true |  |
| resetOverlayPositionBtn | overlayPosition | null | null | showPageOverlay |
| showDiagnostics | showDiagnostics | true | true |  |
| debugLogging | debugLogging | false | false |  |
| hiddenTabPolicy | hiddenTabPolicy | "delay" | "delay" |  |
| autoPauseHiddenDelayMs | autoPauseHiddenDelayMs | 5000 | 5000 | hiddenTabPolicy |
| enterToSendEnabled | enterToSendEnabled | true | true |  |
| globalPasteEnabled | globalPasteEnabled | true / false | true / false |  |
| regularPasteEnabled | regularPasteEnabled | true / false | true / false |  |
| regularAutoSend | regularAutoSend | false | false | regularPasteEnabled |
| regularAutoSendInInput | regularAutoSendInInput | false | false | regularAutoSend |
| niceAutoPasteEnabled | niceAutoPasteEnabled | true / false | true / false |  |
| niceAutoSend | niceAutoSend | false | false | niceAutoPasteEnabled |
| copyButtonEnabled | copyButtonEnabled | true | true |  |
| doubleClickEditEnabled | doubleClickEditEnabled | true | true |  |
| autoCloseLimitWarning | autoCloseLimitWarning | true | true |  |
| limitWarningDelay | limitWarningDelay | 1500 | 1500 | autoCloseLimitWarning |
| queueLookahead | queueLookahead | 3 | 3 |  |
| navFocusHoldMs | navFocusHoldMs | 800 | 800 |  |
| navKeyupReadDelayMs | navKeyupReadDelayMs | 150 | 150 |  |
| navThrottleMs | navThrottleMs | 20 | 20 |  |
| navArrowJumpSegments | navArrowJumpSegments | 1 | 1 |  |
| navCtrlJumpSegments | navCtrlJumpSegments | — | 5 |  |
| speedStep | speedStep | — | 0.2 |  |
| scrollThrottleMs | scrollThrottleMs | 250 | 250 | autoScrollEnabled |
| scrollEdgePadding | scrollEdgePadding | 80 | 80 | autoScrollEnabled |
| waitForMoreMs | waitForMoreMs | 8000 | 8000 |  |
| loopWaitMs | loopWaitMs | 1200 | 1200 | loopOnEnd |
| autoReadCooldownMs | autoReadCooldownMs | 1500 | 1500 | autoRead |
| autoReadStableMs | autoReadStableMs | 800 | 800 | autoRead |
| autoReadMinParagraphs | autoReadMinParagraphs | 3 | 3 | autoRead |
| hotkeyActivate | hotkeys.activate | "U" | "U" |  |
| hotkeyPauseResume | hotkeys.pauseResume | "P" | "P" |  |
| hotkeyNavPrev | hotkeys.navPrev | "ArrowLeft" | "ArrowLeft" |  |
| hotkeyNavNext | hotkeys.navNext | "ArrowRight" | "ArrowRight" |  |
| hotkeyStop | hotkeys.stop | "Escape" | "Escape" |  |
| hotkeyBoundaryStart | hotkeys.boundaryStart | "Home" | "Home" |  |
| hotkeyBoundaryEnd | hotkeys.boundaryEnd | "End" | "End" |  |
| hotkeySessionPause | hotkeys.sessionPause | "Space" | "Space" |  |
| hotkeySpeedDown | hotkeys.speedDown | "[" | "[" | speedStep |
| hotkeySpeedUp | hotkeys.speedUp | "]" | "]" | speedStep |
| hotkeyReplay | hotkeys.replay | "R" | "R" |  |
| hotkeyLoopToggle | hotkeys.loopToggle | "L" | "L" |  |
| hotkeyAutoScrollToggle | hotkeys.autoScrollToggle | "A" | "A" |  |

The legacy start offset `autoReadStartSkipChars` remains available to the skip normalizer. It has no separate control.

## Actions, displays and profile selection

| Existing ID | Function or key |
| --- | --- |
| settingsProfile | optionsPreferredProfile |
| saveBtn | retry outstanding edits |
| resetBtn | reset selected site |
| exportSettingsBtn | save all sites to file |
| importSettingsBtn | choose JSON file |
| importSettingsFile | load selected JSON keys |
| speechRateValue | speechRate |
| volumeBoostLevelValue | volumeBoostLevel |
| exportDiagnosticsBtn | download diagnostic events |
| addEmojiVoiceMapping | emojiVoiceMappings |

## Browser and helper settings

The theme group adds `ttsTheme` in local storage. System follows the OS by default. Light and Dark affect reader surfaces in the current browser profile. The new `overlayMode` selector edits the existing local `ttsOverlayMode:<site>` preference. Auto-collapse starts after four idle seconds. Neither choice changes the reading queue.

The independent mode checkbox controls `independentSpeech` locally and defaults to off. The Windows helper supplies the remaining values through the existing shared panel. The helper controls apply to connected profiles together.

| Existing ID | Helper key | Default | Dependency |
| --- | --- | --- | --- |
| ttsp-mode | mode | continue | Connected helper |
| ttsp-alert | alert | chime | Connected helper |
| ttsp-words | words | 20 | Preview or summary |
| ttsp-resume | resume | true | Interruption |
| ttsp-mute | mute | false | Notifications |
| ttsp-quiet | quietEnabled | false | Notifications |
| ttsp-from | quietFrom | 1320 | Quiet hours |
| ttsp-until | quietUntil | 420 | Quiet hours |

## Local server editor in 1.50

**TTS servers** manages local connections separately from the site settings above. Each record contains a UUID, display name, URL, discovery path, preset, authentication method and optional key, model, voice IDs, JSON template, response format and PCM rate. The Options page and worker share extension IndexedDB. Only an opaque selection in the existing `voiceUri` field syncs. Transfer files omit local server selections and credentials. Editing a record rotates its ID. [Setup and formats](../../edge-extension/README.md#add-a-tts-server-in-options)
