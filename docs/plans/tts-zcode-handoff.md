# Z Code handoff for TTS playback

**Archived on 2026-12-26.** Continue with the [next Z Code implementation plan](tts-zcode-next.md). The owner reported live passes for sequential streaming, muted-tab recovery, cross-profile playback and double-click seeking. The three-turn regression is now committed. The earlier reproduction steps and open items below describe the previous handoff.

**Historical status on 2026-12-25.**
- Done: afee2b2 finds streamed sentence ends on the cleaned text, so the third reply in one tab no longer waits for generation to end (#31); extension 1.37, userscript 3.25.
- Done: e49129e stops reading with a notice when a browser-voice utterance ends without starting, as in a muted tab, instead of skipping the reply in silence; extension 1.38, userscript 3.26.
- Done: Ava speed measured twice in isolated Edge and decided at 2x; caps, voice choice and routing are unchanged. See [decision 0002](../decisions/0002-ava-speed-ceiling.md) and [the evidence](../Research/tts-speed-ava/README.md).
- Done: independent review of both commits found no code defect; the test gaps it found are closed in 445454e and 80801aa.
- Not done: the live-profile checks in section 4 for 1.38, a production build and reload, and listening checks.
- Not done: a failed sentence on the local server path can still advance unheard ([#10](https://github.com/sriharshaguthikonda/Tampermonkey/issues/10)); the muted-tab stop covers browser voices.
- Not done: no watchdog exists for an utterance that fires neither start nor end. Not observed; untested.
- Not done: parity gaps. The extension's `queueFromIndex` lacks the userscript's stream cap, and the 3x allowance for David and James exists only in the extension.
- Not done: a faster local backend, items 1 to 3 in decision 0002.

**First actions.** Preserve the local test and run the [focused check](#5-reproduce-verify-and-ship). Reproduce the Ava timing table in step 1 before testing alternative routes. Leave unrelated local edits untouched.

**Scope.** Preserve voice, rate, playback policy, queue, paused position and existing registrations. Keep the UI frozen except for the already shipped Auto-collapse, Keep collapsed, Keep open and Reset preview controls. The default for a new installation is **short chime and continue reading**. Existing choices win. Do not send private chat text to a service or substitute another voice to get a faster result.

## How to run the handoff

1. Read `AGENTS.md` and the latest local Q&A. Run `git status -sb`, `git log -1 --oneline` and `git diff -- native-host/test-edge.cjs`. Preserve the uncommitted regression. Keep local site matches in `edge-extension/manifest.json`, Q&A, repo maps, caches, browser captures and worker receipts out of commits. Avoid a blanket stash, reset or add.
2. **The Z Code lead must talk to ChatGPT at every step** through the model bridge. This includes research, planning, design, implementation, each failed attempt, testing, review and final verification. Assign the local specialist first. Only the lead contacts ChatGPT. Use one public-safe thread per topic, carry forward the evidence and ask a specific follow-up each time. Record the question, actual provider, advice, independent check and decision locally. Verify primary sources and reproduce claims before acting.
3. For deep research use `submit_chatgpt_prompt` and `fetch_chatgpt_response` with the same job ID. Reuse `conversation_key`. For short follow-ups use `ask_chatgpt` with fallback disabled. Check `provider` and `fallback_used`. If delivery is uncertain or returns `no_stream_after_send`, report it once, recover the existing job and continue independent work without resending. Keep private code, raw logs, profiles, conversations and screenshots local. Follow the bridge prompting guide §§1 and 12.
4. Use the shared Foreman FIFO and the current named local Z Code route in `AGENTS.md`. One local GPU worker at a time. Record assignment ID, expected digest, outcome and acceptance test before dispatch. Verify actual model, handback and artifact, then audit. Workers return proposals only. The lead reviews, integrates, runs live tests and owns Git. Check existing receipts before reissuing work.

| Order | Local specialist | Deliverable | ChatGPT follow-up for the lead |
|---|---|---|---|
| 1 | `test-automator` | Repeatable Ava benchmark and results by backend | What would make these timings misleading? |
| 2 | `browser-extension-engineer` | Red then green three-turn test and fix on both platforms | Which append or rewrite could replay the previous sentence? |
| 3 | `implementation-planner`, then `browser-extension-engineer` | Use step 1 to select a feasible Ava path or document the measured limit | What supported route preserves Ava, pitch and word timing? |
| 4 | `test-automator` | Live queue, loop, seeking, settings and scrolling evidence | Which race can escape a two-profile test? |
| 5 | `error-detective`, then `documentation-engineer` | Independent review, corrected guides and release checks | Which requirement still lacks evidence? |

## 1. Measure Ava before changing speed · [#35](https://github.com/sriharshaguthikonda/Tampermonkey/issues/35)

Start the research thread with this question.

> do deep research on Microsoft Ava Online (Natural) US English in Edge. the same 15 words took 2849 ms at both 2x and 3x with ordered word events. search the web and give me primary source urls in plain text. what can a browser extension actually control after speechSynthesis.speak()? how would you distinguish an engine limit from a timing artifact? compare supported ways to keep Ava and pitch above 2x, including what audio and timing data each route really exposes.

**Recovered baseline.** One isolated Edge pass used the production voice resolver, `Microsoft Ava Online (Natural) - English (United States)`, `en-US`, online, non-multilingual. The passage was “The quiet library has a small window overlooking the trees beside a winding river path.” The numbers below use a monotonic clock. Each run produced 15 ascending word events, with last character index 82.

| Requested rate | Start to end (ms) | Dispatch to end (ms) |
|---|---:|---:|
| 1× | 5808 | 6723 |
| 2× | 2849 | 3144 |
| 3× | 2849 | 3255 |
| 4× | 2868 | 3124 |
| 5× | 2878 | 3216 |

This sample plateaus at the 2× setting. It does not establish a universal engine limit or audible quality. In **two actual Edge profiles**, the resolver selected the same Ava but ended almost immediately with no start or words at zero and near-zero volume. A local control also failed to start in one profile. **Discard these timings.** The cause remains open. The temporary loopback fixture server has been stopped. The earlier David and James results in `774ce10` apply only to those selected local voices.

- Recreate the isolated run in a disposable Playwright Edge profile. The successful run used channel `msedge`, headless, `ignoreDefaultArgs: true` and arguments `--headless=new --no-first-run --no-default-browser-check --remote-debugging-pipe --mute-audio`. Standard test defaults exposed only local voices here. Wait for the actual Ava entry via `voiceschanged`, then start from a click on a neutral loopback page. Use `resolvePreferredVoice()` and `getSafeSpeechRate()` from `edge-extension/modules/40-voice.js`. Set the utterance voice and language explicitly. The isolated test used utterance volume 0.00001. Leave system audio settings alone.
- Repeat through the installed reader in actual Edge profiles using Computer Use and neutral text. Keep existing chats and drafts untouched. Compare the same voice in a normal foreground tab, a background tab and the isolated case. Vary one condition at a time. Record Edge version, voice name/URI, backend, requested and assigned rates, visibility, user activation, start, ordered word offsets, end, errors and cancellation. Use `performance.now()` at each event. Separate time to first speech from reading duration. No start, missing words, premature end or substitution means an invalid sample. Diagnose that before interpreting speed.
- Warm up, then alternate 1×, 2× and candidate rates for at least three paired runs per passage. Include a longer neutral passage with punctuation and several sentences. Report median duration and spread, plus failures. For identical complete text let `D(r)` be median start-to-end duration. Report both **effective speed** `D(1)/D(r)` and **gain over the 2× setting** `D(2)/D(r) - 1`. Here the 3× gain was zero. A small deviation of the 2× baseline from exactly 2.00 is insufficient. Require a repeatable improvement beyond observed variation over 2× and a measured speed above 2× normal on both passages. Verify intelligibility, pitch, highlight alignment, pause/resume, seek, cancellation and replay before claiming success.

## 2. Fix the same-tab streaming stall · [#31](https://github.com/sriharshaguthikonda/Tampermonkey/issues/31)

**Reproduce first.** The local diff in `native-host/test-edge.cjs` extends `streamedReply()`. On a fresh checkout recreate this case after the existing final-tail assertion. Use the synthetic composer, distinct turn IDs, Auto-read on, start skip zero, Gap trim on and general loop on.

1. Start A with “Follow one.” While A speaks, submit B with exactly the same text. Wait for a sentence handoff, finish A and verify B starts exactly once.
2. During B, append C with “Follow three.” and keep the fixture Stop button present. C should request a sentence handoff while generation is still active. The observed timeout is in `transfer(2)`. A and B were spoken, C was pending, no early handoff was scheduled.
3. Finish B, assert that C starts before Stop disappears, then grow C to “Follow three. Next.” followed by an incomplete fragment. Replace its DOM node without changing its turn ID. Verify only “Next” is newly spoken and the fragment is spoken once after settling. Turn off looping and check for silence. Count by turn and spoken offset. A and B intentionally share words. Gap trim may omit terminal punctuation in the audio log. Test sentence detection and spoken output separately.

**Leading explanation to verify.** `50-text.js` removes trailing ASCII terminators in `trimGapForParagraphEnd()`. `55-selection.js` retains both `cleanedText` and trimmed `text`. `69-stream.js` currently scans the latter in `nextStreamSlice()`. Compare with Gap trim off and with a partial next word after the period. The existing fixture includes that partial word, which leaves the earlier period intact.

- Detect sentence boundaries on cleaned text before trimming. Keep the spoken gap policy. Prove that the saved cursor, rewrite check and audio slice use compatible offsets when punctuation becomes internal. Trace `advanceReplyStream()`, `finishReplySlice()`, `70-auto-read.js`, `75-queue.js` and `16-coordination.js`. Advance only on completion. Test short replies, abbreviations, decimals, CJK, cancelled generation, rewritten prefixes, navigation and stale callbacks.
- Implement in `edge-extension/modules/` first. Port to `Tampermonkey_scripts/ChatGPT Universal TTS Reader with Precision Navigation & Highlighting.js`, carrying the already cleaned text through metadata and paragraph construction. Extend `test_tts_stream.js` for parity. Retain Driftwatch selectors. Remove temporary text dumps from the test before committing. Repeat the three-turn test five times, including Web Audio coverage, then verify a live non-sensitive turn before closing.

## 3. Decide if faster Ava is feasible

Treat the existing high-speed local TTS model as a **separate benchmark**. Identify its documented local interface and tested settings before assuming it is the configured server. Compare identical text, audio duration, first-speech latency, intelligibility, pitch and word alignment. Keep model details and assets local. Verify whether any backend actually provides the same Ava voice.

| Experiment | What to measure | When to stop or proceed |
|---|---|---|
| Browser speech | Trace the requested and assigned rates through `40-voice.js`, `70-auto-read.js` and `75-queue.js`. Compare direct utterances with the reader on the same voice. | Natural voices already pass the requested rate. If both plateau, stop raising slider or local-voice limits. Determine whether a supported interface can expose Ava audio or reliable timings. |
| Pauses and buffering | Compare single and multi-sentence readings. Separate first-start delay, inter-utterance idle gaps and time inside utterances. | If total elapsed time is T and removable gaps sum to G, the optimistic gain factor is T/(T−G). Use this to rule out gap reduction as a path to the target. Do not remove words or overlap speech. |
| Local synthesis | Inspect the configured loopback `/v1/voices` and `/v1/tts` contract. Compare synthesis time and returned PCM duration separately. Check the caller and background limits in `00-namespace.js`, `70-auto-read.js` and `background.js`. | The default loopback endpoint was unavailable during the earlier check. Both extension guards for this path cap at 2×. Keep them until a controlled backend-specific test proves safe support. A faster response from the server alone saves latency. |
| Pitch-preserving compression | Only for a supported, authorized source of the same voice's audio. Compare a media element with pitch preservation against an established time-stretch implementation. Use the same short input buffer for each trial. Measure duration, artifacts and CPU load. | For a measured 2× source, a 3× target needs a further 1.5× speedup. Verify actual output. Changing only an audio buffer's playback rate can shift pitch. Reject pitch drift, missing syllables or broken controls. |

**A concrete test for the pause hypothesis.** A 3× reading of the 5808 ms sample would take 1936 ms. The 2× run would need to lose at least **913 ms (32%)**. This was a single utterance, so inter-utterance scheduling cannot recover those milliseconds. Word onsets alone do not reveal silence. Where authorized PCM is available, measure actual pauses and protect consonants and natural phrase breaks. Less than 913 ms of removable time rules out pause trimming alone for that target on this sample.

**Test compression separately from synthesis.** Render once, then replay the same authorized buffer unmodified and with a pitch-preserving method. On the measured sample a 1.47× compression factor is close to the 3× target. Compare intelligibility at the same duration against native high-rate synthesis if available. Check numbers, names, sibilants and rapid transitions. A synthetic or unrelated buffer can validate scheduling only. A successful PCM experiment still requires a supported way to obtain the requested voice.

For PCM, inspect `35-server-tts.js` and `70-auto-read.js` for first playback, queued sources, pauses, seek offsets and `scheduleServerWordHighlights()`. Use the actual output timeline. For variable compression, retain a source-to-output time map. Verify cancellation also clears scheduled audio, highlights and pending callbacks. Never capture system audio or other tabs as a shortcut. Apply the repo's prior-art gate before adding a new subsystem or dependency.

**Separate selection defect.** Test `en-US-AvaNeural` as a server ID with both `en-US` and missing language metadata. The current word-boundary matcher can miss joined names and the server mapper defaults missing language to `en`. Test explicit selections, emoji overrides, US Ava Online, Ava Multilingual, Java and Avalon. Check userscript `findAvaVoice()` as well. Selection fixes cannot explain the measured plateau after the correct voice was selected.

**Decision.** If no supported route beats the baseline while retaining Ava and quality, report the measured ceiling per backend, rejected approaches and what evidence would reopen the decision. Leave voice choice, routing and caps unchanged. No automatic model switch, undocumented service or new paid account.

## 4. Verify what has shipped

The extension was at **1.36** and the userscript at **3.24**. Three Edge profiles previously loaded the extension, two from source and one from the production build. The shared helper was updated and the paused list was preserved. Recheck live state before deployment. Use disposable fixtures for destructive tests. The Windows helper applies to the extension only. The userscript has its own browser speech path.

| Issue | Pushed baseline | Remaining acceptance checks |
|---|---|---|
| [#29](https://github.com/sriharshaguthikonda/Tampermonkey/issues/29) | `e2b5177`, `f30159e`, `8e1efb0`, `579eaad` | In real Edge profiles test looping A, queue B then C, then return to A with the correct bookmark. Include late arrivals, Stop cancelling the return, pause/resume and a lost reader. Verify no overlapping speech or stale callback reclaim. Test one short chime at a sentence break under the default policy, quiet hours and deduplication across reconnect. Preserve custom policies. Check `native-host/Policy.cs` and `16-coordination.js`. |
| [#31](https://github.com/sriharshaguthikonda/Tampermonkey/issues/31) and [#30](https://github.com/sriharshaguthikonda/Tampermonkey/issues/30) | `460ca21`, `66be252` cover streaming and busy profiles | Same-tab follow-latest should move the loop to the new reply. Cross-profile queue mode returns to the original. Test fixed-message loop and Auto-read off separately. Keep manual double-click A → B → A seeking as a distinct issue. Check both engines and the exact highlighted word after seeking. |
| [#22](https://github.com/sriharshaguthikonda/Tampermonkey/issues/22) | `9f0f0b1`, `123ea79` | Confirm autosave survives reload. Rapid edits, profile changes, concurrent broadcasts and failed writes must preserve pending values and avoid writing to the wrong profile. Check `edge-extension/panel.js` and `options.js`. |
| [#33](https://github.com/sriharshaguthikonda/Tampermonkey/issues/33) and [#34](https://github.com/sriharshaguthikonda/Tampermonkey/issues/34) | `d9d3f9a`, `e7effb8`, `e3cfd0c` | Check four idle seconds, keyboard focus, the compact handle, persistence and scoped reset. Verify `90-scroll.js` leaves roughly a quarter of usable space below the highlight in a nested scroller with a fixed composer. Include zoom, a short window, DOM replacement, manual scrolling and Auto-scroll off. |

Leave [#32 Options V2](https://github.com/sriharshaguthikonda/Tampermonkey/issues/32), [#36 shared status](https://github.com/sriharshaguthikonda/Tampermonkey/issues/36) and the speed display in #35 parked under the UI freeze. The design is recorded in #32. For the separate prompting review, compare the effective lead instructions across harnesses with the bridge guide. Check where the deep-research request is lost. Keep global edits outside this extension change.

## 5. Reproduce, verify and ship

Run in PowerShell at the repo root on Windows with Node, Edge and an existing Playwright installation. Set `PLAYWRIGHT_PATH` to its package directory if module resolution needs it. The focused run should reproduce the stall **only with the new three-turn case present**.

```powershell
$env:TTS_STREAM_ONLY = 'yes'
try {
    node native-host/test-edge.cjs
    if ($LASTEXITCODE) { throw 'Streaming test failed' }
} finally {
    Remove-Item Env:TTS_STREAM_ONLY -ErrorAction SilentlyContinue
}
```

After the fix, rerun the focused test and then run the full suite in a fresh shell.

```powershell
Get-ChildItem -File 'test_*.js' | ForEach-Object {
    node $_.FullName
    if ($LASTEXITCODE) { throw $_.Name }
}
node native-host/test.cjs
if ($LASTEXITCODE) { throw 'Native host test failed' }
$env:TTS_WORKER_TEST = '1'
$env:TTS_NATIVE_VOICE_TEST = '1'
node native-host/test-edge.cjs
if ($LASTEXITCODE) { throw 'Edge integration failed' }
git diff --check
```

The 20 root scripts and native/Edge suites passed **before** the local three-turn test was added. The fixture uses a browser speech stub or silent PCM. The optional native voice check does not certify Ava. Record automated, live-profile and listening results separately.

- Correct `native-host/README.md` where it still instructs a manual save, and `edge-extension/README.md` where it describes 1.35. State the verified behavior and limitations. Bump the userscript version when its code changes. Preserve raw update URLs.
- Build with `node build.js` from a clean snapshot of intended changes, away from the installed production directory. Verify source and production content, extension permissions and both registrations. Avoid reloading live readers during playback or replacing active chat tabs.
- Have the independent reviewer reproduce each result. Scan the outgoing patch for secrets and private data, commit only the scoped files, push each commit immediately to the existing branch and verify its remote hash. Keep issues open where live evidence is missing. Report commits, tests, benchmark medians and spread, limits and the next decision.
