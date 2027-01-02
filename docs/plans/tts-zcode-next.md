# Z Code work plan for the TTS reader

2 January 2027 · Edge 1.51 and userscript 3.34 implement optional Reverb playback under `windows-reader-v2` (**ADAPT**). Edge verified visible word progression on both CPU voices across restart. The userscript trial used synthetic HTTPS. Keep the Ava default and the separate listening work for #35. Voice matching remains deferred under `local-reference-v1` (**DEFER**). [Setup and checks](tts-reverb.md) · [Prior art](../Research/tts-speed-ava/reverb.md)

29 December 2026 · [Server setup, architecture and acceptance](tts-server-options.md) takes priority. The owner confirmed Pastest works. Preserve the local matches. Open issues at intake are #19, #20, #21 and #35.

Extension 1.50 adds [eight server presets including custom JSON POST](../../edge-extension/README.md#add-a-tts-server-in-options). Live Piper HTTP passed isolated Edge testing. The [latest benchmark](../Research/tts-speed-ava/backend-matrix.md) separates native speed from offline tempo changes. Keep the open issues below tied to their original acceptance criteria.

28 December 2026 · Working branch `enhance-tts-functionality` through [ac145ca](https://github.com/sriharshaguthikonda/Tampermonkey/commit/ac145ca) · [Open issues](https://github.com/sriharshaguthikonda/Tampermonkey/issues?q=is%3Aissue+is%3Aopen)

**Seven follow-ups closed.** Extension 1.48, the matching Windows helper and userscript 3.32 passed development and production builds, 26 root scripts, the native host tests and 24 isolated Edge checks. Testing used temporary profiles, synthetic pages, simulated server responses and real browser speech events. The installed helper and profiles were left alone.

| Issue | Implementation and earlier revision for rollback | Evidence |
| --- | --- | --- |
| #18 | e2270a7 after f8e44c7, with detached-node cleanup in bc3b63a. The maintained userscript shares observer scheduling, startup isolation and protected diagnostics. | Navigation, unsubscribe during deferred delivery, streaming queue limits, reload and content-free diagnostics passed. |
| #22 | 8de2fae after e2270a7. The worker serializes profile writes. Options, the popup and overlay retain failed edits and offer retry. | Edge rejected an oversized sync item. Retry, switching profiles, stale acknowledgements and a browser restart preserved the correct values. |
| #23, #33, #34 | bc3b63a after 8de2fae. Both overlays use readable themes and keep the handle clear of the composer and active word. | Checked keyboard and touch, theme changes, compact mode after reload, nested scrolling, reduced motion, range and paragraph fallbacks and 200% text zoom. |
| #32 | f3fd950 after bc3b63a. A continuous Options page with nine sections, search, profile and theme controls. See the [control inventory](tts-options-inventory.md). | All 84 baseline IDs and 13 bindings remain. Verified the popup search shortcut, labels, focus, System theme, 320 px layout and 200% Edge zoom. |
| #36 | 36b3af0 after f3fd950. Popup, panel and helper explain waiting and expose failed replies. | Auto-read off, incomplete text, helper loss, blocked ownership, paused and offline sources, cross-profile retry at the original offset and worker restart passed. |
| #35 | 1f9b5d8 after 36b3af0. Both readers explain applied rates and offer a 1× reset. 8418944 tests explicit selection and restoration. | Thirty short trials passed with David and James. [Measurements and pause caveats](../Research/tts-speed-ava/README.md#explicit-local-voices-on-28-december-2026). Listening remains open. |
| #19, #21 | ac145ca after 8418944. Bootstrap preserves newer settings received during a stalled initial read. | In Edge a delayed result used to re-enable Global paste after it was disabled. The same scenario now preserves the user's choice. An isolated setter failure and timeout each produced one initialization and one listener. The synthetic composer accepted one neutral paste and respected dialogs, menus and other editors. |

### What remains

- **#19** needs a neutral paste outside an editor in the previously affected and working profiles on the same build, with sending disabled and empty drafts. The signed-out guest request returned HTTP 403 before any paste.
- **#21** needs the same live comparison to confirm one initialization and one listener in each profile. Record the startup and paste results separately.
- **#35** needs listening for missed words, clipping and pause latency at the higher local rates. Keep automatic routing and the extension's 2× server cap unchanged.
- **#20** stays behind ChatGPT verification. Review licenses and the existing adapter work before the single-site pilot. No additional host permission was added.

### Using the changes

Open Options and search for a setting, for example “chime”. Choose the intended site profile before editing. Shared playback controls apply across participating browser profiles. Wait for Saved. After an error, keep the view open, correct the input if necessary and choose Retry. Reset preview only restores overlay mode and position. System follows browser appearance. Open Last playback rate in the overlay to return new speech to 1×.

Deploy the Windows helper and extension together. For rollback, restore the prior matching pair and preserve settings. Correct an automatic userscript update with a higher version on the same update URLs. The prior released pair was extension 1.41 and userscript 3.29.

Fourteen local Z Code assignments covered planning, implementation drafts, tests, independent review and the quick guide. Independent review found a stale detached-node path. The lead corrected those proposals, replaced a test that could pass without visible controls and verified the integrated changes. Raw worker receipts, screenshots and individual timing traces stay outside Git.

## Previous release

Extension 1.41 and userscript 3.29 passed both builds, 26 root scripts, the Windows host suite and 18 isolated Edge checks. The Edge tests use temporary profiles, real Web Audio and a local host. Synthetic replies and server responses make the failure cases reproducible. They do not establish adoption in an installed profile.

| Issues | Change | Verification |
| --- | --- | --- |
| #10 and #6 | 010c9ad stops at the unheard sentence and rejects stale audio. Update the native helper with the extension. | Before the fix C played after B failed, an obsolete fetch survived replacement and an alert could restart a failed read. Tests now verify explicit cross-profile Resume, backoff, badge recovery, cache ownership and suspension with and without a scheduled source. |
| #11 | 2a68d11 adds the slot regression. Production accounting stayed unchanged. | Missing and duplicate releases both failed the control test. The actual implementation drained the queue, requests and timers. |
| #7 | f2bee30 bounds deferred cleanup. | With idle callbacks withheld the peak fell from 1,000 to 50 on both paths. Edge retained 1,000 link listeners, edited text and the active highlight. Final backlog was zero. |
| #26 | 62ea9dd removed eight empty historical sections. | The archived snapshots and substantive notes were preserved. |
| #27 | 2ddbfde reports each failing media or highlight operation once. | Thrown errors and rejected promises warn without printing exception details. Normal cleanup stays silent. |
| #28 | 55d007c moved two obsolete scripts to the archive. | Both file hashes match the originals. The maintained path and both update URLs are unchanged. |

Local Z Code specialists supplied test drafts, cleanup changes and counterexamples. The lead corrected contradictory queue assertions and asynchronous checks, then verified the integrated code. A proposed pause workaround was declined after Edge measured both audio levels in sequence with the audio clock frozen during suspension.

## What to preserve

The owner confirmed four live passes. Use these as regression checks after every change to playback, storage or navigation.

| Live result | Repeat after a change |
| --- | --- |
| Sequential streaming (#31) | With follow-latest enabled, loop A, generate B then C, replace a node mid-stream and finish an incomplete tail. Read stable text once. Repeat with identical turns, Auto-read off and a manual stop. |
| Muted-tab recovery | End a browser utterance without a start. Stop at the unheard sentence, show the reason, unmute and explicitly restart. Silence alone cannot prove the old speaker has stopped. |
| Cross-profile playback (#29) | Use two Edge profiles. Start A, queue B and C, drain in order, return to the A bookmark once. Repeat with stop, a lost grant, reconnect, explicit takeover and independent mode. No competing speech in coordinated mode. |
| Double-click seeking (#30) | While A plays, seek to B and back with looping on and off. Include a new reply, identical text, a re-render and rapid clicks. Only the last manual selection may speak. Check the highlighted word. |

The earlier release in PR #37 used extension 1.38 and userscript 3.26. Both builds, 21 root scripts, the Windows host suite and 15 isolated Edge checks passed. The four live results came from the owner. Record any additional voice, build and profile combinations separately.

## Original execution order and regression checklist

1. **Check userscript parity.** Start #18 with the observer bus and diagnostics. Keep #6, #7, #10 and #11 as regression checks.
2. **Make writes observable.** Complete #22 before enabling new settings. Run the #19 and #21 profile comparison in a separate session when the appropriate profiles are available.
3. **Verify shipped controls.** Close gaps in #33 and #34 before changing overlay layout. Establish #23 contrast checks and capture the settings inventory.
4. **Implement the approved Options V2 design** in #32 after #22 and the inventory. Keep the wider UI freeze outside the tracked work. Separate #35 speed feedback and #36 shared status from the Options change. #36 depends on #10 and #22 reporting real states.
5. **Maintain and extend.** Keep #20 as its own design and pilot after confirming the existing site stays stable.

Check the current issue body and recent comments before each assignment. If an issue is already fixed, verify the original failure case and record the evidence. Do not rewrite working behavior to manufacture a change.

## How the Z Code lead delegates

Work on `enhance-tts-functionality`, the raw userscript update branch. Fetch both it and `gemini-version` first. Confirm branch, upstream, local changes, the active Q&A and the latest instructions. Review PR [#37](https://github.com/sriharshaguthikonda/Tampermonkey/pull/37) for the default-branch release boundary. Compare maintained paths when preparing future releases. Keep raw page captures, Q&A, local permissions, credentials and machine metadata out of published changes.

The lead owns scheduling, integration, real browser actions, builds, verification and Git. Delegate each useful outcome, including revisions, to a named terminal specialist. For each issue use the following sequence.

| Assignment | Specialist | Required return |
| --- | --- | --- |
| Scope | `implementation-planner` | Recheck the dependency, affected files and smallest independent change against current code. |
| Reproduce | `test-automator` | A deterministic failing test or a reasoned non-reproduction with controls. The lead runs it on the baseline. |
| Fix | `browser-extension-engineer` | An Edge patch limited to the reproduced path, covering cancellation and cleanup. |
| Port | `browser-extension-engineer` in a fresh assignment | After Edge passes, translate the behavior to the maintained userscript and run equivalent tests. Explain platform-only exceptions such as native messaging. |
| Challenge | `error-detective` | Independently trace the candidate and supply one adversarial case, a finding with reproduction, or the remaining evidence gap. Route fixes back to the relevant specialist. |
| Finish | `documentation-engineer` | Update the affected guide, checks and rollback steps using verified results. The lead compares the final diff with the brief. |

### Expand the assignments at runtime

The initial list is open-ended. The lead can add as many bounded assignments as findings warrant within the issue. Split at a new failure mechanism, platform boundary, disputed diagnosis, missing test, partial handback or reviewer finding. A worker reports discoveries to the lead and stops at its own boundary. No worker delegates, writes Git state, activates services or changes live profiles.

- Before each dispatch, record the parent issue, unique job ID, expected outcome, allowed files, baseline SHA, role, request digest, acceptance check and dependencies locally. Hash compact UTF-8 JSON with sorted keys `brief` and `role`. A changed brief gets a linked ID.
- Follow the installed Foreman native runbook and verify the role and model through `native_cli.py registry`. Use the shared `local.sh -w 3600 --qwen --zcode-agent` route from Git Bash with a self-contained brief. The text route has no file access. Give it the minimal relevant source and ask for actual test or patch text. Use the local stdin route for sensitive material.
- One active worker per actual model across sessions. Qwen and Ornith share one exclusive GPU queue. Queue independent assignments without nesting holds. Overlap eligible distinct resources only with confirmed capacity, separate ownership and no overlapping edits. The browser's synthesis slots are unrelated to worker scheduling.
- Follow the same job across waits. Inspect progress at 420 seconds. Queue time is not a failed attempt. Check the actual child model, parent return, artifact hash, restoration and independent test before accepting. Diagnose and retry a failed assignment locally once. Only then consider a verified subscription for sanitized work, with supervisor-native agents last. Keep private work local. Reconcile uncertain shutdown before replay.
- After local assignment, the lead consults ChatGPT through the model bridge at useful design, failure, review and verification steps. Reuse a public-safe thread. Check provider and fallback, verify advice independently and recover uncertain deliveries by job ID without resending. Use no private code, logs, chats or identifiers.
- Record each return, correction, rejection, exception and integrated hash. Run the local Foreman audit against the full list. Report partial coverage honestly. Resume from the last verified commit and outstanding job IDs after any interruption.

**Example of a new finding.** If retrying B after #10 makes C play twice, suspend that patch. Assign `error-detective` to distinguish a late prefetch from an old scheduled source. Give `test-automator` one case for each ordering. Assign the cache case to #6 and the source cancellation case to #10. Integrate each passing patch separately, rerun both interleavings and the four live cases, then resume the original retry task. A new unrelated product feature goes to the backlog.

## Playback regressions and storage work orders

### #10 regression · Stop on a failed server sentence

- Trace `playServerSentence` in `edge-extension/modules/70-auto-read.js`. Inject HTTP failure, timeout, invalid PCM, missing buffer, unavailable graph, rejected resume and thrown source start separately. Include a queued next source and a prefetch failure while the current sentence plays normally.
- In the active foreground failure path, retain the response identity, paragraph, sentence and start offset. Clear timers, highlights, scheduled audio and stale callbacks. Coordinate release using the existing stop acknowledgement. Never treat a timer as evidence of silence. A speculative fetch failure must not interrupt healthy audio.
- Show a concise recovery notice using existing controls. Retry the same sentence on explicit action, with no automatic skip or endless retry. Count consecutive failures, back off repeated requests and report degraded service after three failures. Reset on successful playback. Log only the failure class and numeric position. Keep the voice, loop and queue policy.
- On the userscript path audit `playServerSentence`, `playServerAudio`, rejected `play()` and error callbacks that invoke `onComplete`. Test A → failure → retry B → C, stop during retry, seek, pause and ownership transfer. Verify B plays once and the previous owner remains silent. Separately simulate a browser utterance with neither start nor end. Investigate this unobserved case without introducing a timer that advances speech.

### #6 regression · Discard stale prefetch results

In `70-auto-read.js`, inspect `getOrFetchServerSentenceAudio`, `primeNextServerSentence`, `_prefetchNextParagraphSentences` and eviction. Keys already include the playback session. Distinguish wasted cache retention from audible reuse. Resolve an old request after stop, seek or handover and after a replacement request has begun. Verify request ownership both before dispatch and at settlement, including rejection and cleanup. Dispose of obsolete buffers and URLs without deleting newer entries. Valid next-paragraph prefetch must still work. Test the userscript's different key scheme with identical prefixes, changed voice and changed speed.

### #11 regression · Prove whether the synthesis slots drift

The cache hit in `edge-extension/background.js` releases its slot and returns before the network `try/finally`. Removing that release in isolation could leak a slot. Instrument acquisition, transfer, release, request removal and timeouts in a test. Occupy both slots with deferred misses, queue hits and misses, then cancel one, reject one and repeat with delayed completions. Check that active synthesis stays between zero and two, each acquisition ends once, queued work progresses, and no timers or requests survive the drain. Two fresh misses must then run together. If all checks pass, retain the regression and document non-reproduction. Change accounting only for a demonstrated failure.

### #7 and #18 · Long sessions and parity

- For #7, delay idle callbacks while navigating 1,000 paragraphs. Measure the peak and final `pendingReverts` size in `65-prewrap.js`. Test detached nodes and a paragraph re-highlighted before cleanup. Coalesce or drain bounded batches. Preserve live text, links, listeners and the current highlight. Require a bounded backlog under sustained load and zero after stop.
- For #18, compare observer subscriptions, diagnostics, logging guards and startup isolation against the maintained script. Use `75-queue.js` and both `queueFromIndex` implementations to test the streaming lookahead limit. Edge calls getEffectiveQueueLookahead(), which returns zero for a stream or a coordinated grant. The userscript caps maxIndex directly. Confirm both paths queue only stable content and restore ordinary lookahead when eligible. Demonstrate no duplicate observer or speech after repeated navigation, no raw text in diagnostics and no regression to #31. Track the David and James rate gap under #35.

### #22 · Make save failures visible before redesigning Options

Inventory writes in `background.js`, `profile.js`, `modules/00-namespace.js`, `options.js`, `popup.js` and `panel.js`. The first two still have unchecked sync writes. Preserve the existing delayed-save and shared-setting protections. Read callback errors inside the callback, cover rejected promises and synchronous exceptions where applicable, and acknowledge success only for the current edit. Keep unsaved values available for retry.

Test quota rejection, unavailable storage, two writes finishing out of order, an external broadcast during editing, switching site profiles while saving, import failure and browser restart. Verify that profile A's delayed save never overwrites B, a stale success never clears a newer failure, and valid settings survive a partial failure. Reuse `test_shared_settings.js` and `test_options_settings_transfer.js`. Distinguish site-specific settings from browser-profile playback coordination.

### #19 and #21 · Separate live verification

Run the bootstrap, paste-guard and composer fixture tests. Then compare a previously working and affected Edge profile on the same build, matching relevant settings. On a clean live ChatGPT page confirm one initialization and one paste listener. Use neutral text with auto-send off and an empty draft. Verify paste outside an editor reaches the composer once and that open dialogs, menus and other editors are respected. In isolation, stall sync, throw during application, then deliver a late result. Defaults must boot once and late settings must apply safely. Record the two issue outcomes separately. For selector changes read the September churn plan and evidence on the working branch and use driftwatch.

## Interface work orders

### #33, #34 and #23 · Verify before redesign

- **#33** already has mode controls in `87-ui.js` and an Edge fixture. Verify four idle seconds, hover, drag, keyboard focus, Enter, touch, position and mode after reload, resize and zoom. Check that the compact handle avoids the active word and composer. Reset preview must preserve rate, other settings, queue and playback position.
- **#34** already targets 73% of the usable scroll space in `90-scroll.js`. Measure the highlighted line against the visible nested scroller after excluding fixed header and composer. Test wrapped lines, short windows, 200% zoom, word and paragraph fallback, long replies, reduced motion, manual scroll delay and Auto-scroll off. Expect roughly a quarter of the area below the line, with no jitter. Record edge-of-document exceptions.
- **#23** reproduce both copy buttons in System mode with a light OS. Inspect computed colors and focus states in all themes and after a live OS change. Verify readable labels, icons and focus indicators in the actual overlay. Reuse shared theme variables and test the equivalent userscript controls.

### #32 · Options V2, in four reviewable changes

1. Inventory every existing control ID, storage key, default, profile scope, dependency and shortcut. Capture a before/after comparison. Reuse `options.html`, `options.css`, `options.js` and popup styling. Preserve import/export, text processing, emoji mappings, voice options and existing preferences.
2. Keep all sections mounted in one scrollable document. Add a sticky header and sticky table of contents with labeled color icons, anchor offsets, active-section tracking and responsive navigation. Preserve the current visual language. Group dependent controls and make adjacent checkbox labels clickable.
3. Index labels, common aliases, help and collapsed groups. Search for loop, chime, keyboard, scroll and speed. Reveal matches with section context, provide an actionable empty result, restore the page on clear and link to search from the popup.
4. Connect System, Light and Dark across surfaces, with live OS following only in System. Use #22 acknowledgements for Saving, Saved and retry states. Keep reset/import separate. Connect the existing overlay mode and preview the scroll position. Verify keyboard navigation, focus, zoom, 320 px and wide layouts, theme contrast and propagation after reload. Require actual Edge screenshots with synthetic content and a control inventory showing no losses.

### #35 · Tell the listener what the speed means

Read [decision 0002](../decisions/0002-ava-speed-ceiling.md) and [the measurements](../Research/tts-speed-ava/README.md). In the two saved short-passage runs, 2× and 3× took approximately 2.86 and 2.85 seconds, then 2.89 and 2.86 seconds. This establishes a plateau for the tested Ava Online path. Do not generalize it to every Microsoft voice.

Keep the 0.5–5× request slider. Distinguish requested speed, rate applied by the reader and measured throughput. Use “unmeasured” when no comparable sample exists. Show why a voice is limited and offer a way back after faults. Check `40-voice.js`, `75-queue.js`, `getSafeServerSpeed` and `clampServerSpeed`. Keep both server limits at 2×. Preserve voice selection and prohibit automatic cloud fallback.

Compare the same neutral passages and voice at 1×, 2×, 2.25×, 2.5× and 3×. Separate dispatch latency from start-to-end duration. Reject missing or out-of-order boundaries, substitution, clipped words, broken highlighting or failed pause, resume, seek and cancel. Verify the local David and James allowance and fault fallback before porting it. A different backend requires separate measured intelligibility, timing and compatibility evidence under decision 0002. Keep private models and recordings local.

### #36 · Explain silence and recovery

Map states from `16-coordination.js`, `coordinator.js` and `panel.js` to the current source, reason for waiting and next safe action. Test Auto-read off, waiting for stable text, another profile speaking, paused, helper unavailable, failed server sentence, offline source and failed save. Keep unread items and essential controls reachable while collapsed. Verify focus goes to the correct source only on request, retry preserves the bookmark, reconnect does not duplicate speech and independent mode stays opt-in.

## Remaining backlog

| Issue | Assignment and completion evidence |
| --- | --- |
| #20 | Defer new adapters until the ChatGPT regression suite is stable. Review existing implementations and licenses before new infrastructure. Pilot the current site behind a narrow adapter for message, composer, completion and observer scope. Prove parity before adding any site or permissions. |

## Verification, publication and rollback

Run from a clean Windows checkout of the candidate next to the existing `driftwatch` checkout with its test dependencies. Use the installed Edge and Playwright package. Set `PLAYWRIGHT_PATH` to that package directory if necessary. The build replaces its own `dist` outputs, so use a snapshot away from any installed reader.

```powershell
$ErrorActionPreference = 'Stop'
node build.js
if ($LASTEXITCODE) { throw 'Build failed' }
Get-ChildItem -File -Filter 'test_*.js' | ForEach-Object {
    node $_.FullName
    if ($LASTEXITCODE) { throw $_.Name }
}
node native-host/test.cjs
if ($LASTEXITCODE) { throw 'Host suite failed' }
$env:TTS_WORKER_TEST = '1'
$env:TTS_NATIVE_VOICE_TEST = '1'
node native-host/test-edge.cjs
if ($LASTEXITCODE) { throw 'Edge suite failed' }
```

- Add targeted failure tests for each work order. For a streaming-only diagnostic use `TTS_STREAM_ONLY=1` in a separate process. Clear that filter for the full suite. Recheck saved rate evidence with `node native-host/bench-ava.cjs --report <file>`.
- Record SHA, affected paths, versions, scenario, backend, expected and actual result, failing and passing commands, reviewer, outstanding risks and rollback commit for each issue. Separate synthetic checks, live Edge results, listening tests and CI. Keep screenshots, private data and worker records local. Never infer profile adoption from a successful build.
- Block shipping on silent skips, duplicate speech, stale playback reclaim, a lost setting or false save success. Preserve live sessions, installed registrations, user choices and unrelated changes. Use a clean candidate and exercise the affected live scenarios before closure.
- Keep implementation commits small. Bump versions for changed release artifacts, preserve both userscript update URLs and review the exact outgoing diff for private data. Sync and push each commit immediately under the repository rules. Verify the remote SHA. Do not merge unrelated branch history or purge the raw update branch.
- If a regression appears, stop the affected release and preserve a minimal synthetic reproducer. Revert the responsible change with a new commit, rerun the affected checks and use a higher version for a corrective auto-update. Preserve storage and installation identity. Report the remaining issue and its next assignment.
