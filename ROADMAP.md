# Roadmap

## Active Phase (P0, users broken): ChatGPT 2026-09 churn repair (Churn Event #2)

- Plan: [PLAN.md](docs/plans/chatgpt-2026-09-churn/PLAN.md)
- Evidence: [docs/Research/chatgpt-2026-09-churn/](docs/Research/chatgpt-2026-09-churn/) (live DOM probe 2026-09-21, feature inventory, driftwatch gap analysis, Mar/Jul/Sep DOM diff)
- Why: the 2026-09 chatgpt.com redesign removed data-testid, data-message-author-role and #prompt-textarea; one exchange root now holds both user and assistant units; most TTS features stopped finding their targets.
- Approach: repair runs through driftwatch (pack v2) per the churn roadmap docs/plans/churn-resistant-framework/01-ROADMAP.md; edge extension first, then userscript parity.

Status:
- Planned 2026-09-21. Implementation not started.

## Active Phase: Auto-Read Navigation Controls

Goal: Add scoped automatic-reading start skip, single-message looping, separate arrow navigation skip, and editable shortcuts across Edge extension and Tampermonkey userscript.

Requirements:
- Auto-read can skip a configured count of characters, graphemes, words, or sentences at the start of a newly detected ChatGPT assistant message.
- Auto-read can loop only the current ChatGPT assistant message when configured.
- Left/right arrow navigation has its own configurable segment jump, separate from click/auto-read skip.
- All current TTS shortcut keys are editable in settings, and empty values disable the shortcut.
- Edge extension is implemented first, then parity is ported to `Tampermonkey_scripts/`.

Status:
- Planned 2026-06-11.
- Implementation in progress on branch `enhance-tts-functionality`.

Follow-up candidates:
- Per-site adapters with site-specific message detection and heuristic fallback for unknown pages.
- Explicit read modes: newest answer, current visible answer, selected text, clicked paragraph, current ChatGPT message, all assistant messages, only unread/new assistant messages.

Verification:
- Run JavaScript syntax checks on touched Edge and userscript files.
- Run focused repo tests where available.
- Check git diff for unrelated changes before commit.

## Decisions

- [0001 — Token-anchored class selectors; settings parity via export/import](docs/decisions/0001-token-anchored-selectors-and-settings-parity.md)
- [0002 — Ava speed ceiling: 2x for online voices; caps unchanged](docs/decisions/0002-ava-speed-ceiling.md)

## TTS playback: shared reading, streaming and speed

**2 January 2027 · Edge 1.51 and userscript 3.34.** Optional local Reverb uses 1× synthesis and pitch-preserving playback up to 2.25×. Both narrators showed visible word progression in Edge across restart. The userscript passed a synthetic HTTPS permission and reading trial. Installed-site verification and Ava listening remain open. [Setup and checks](docs/plans/tts-reverb.md) · [Research](docs/Research/tts-speed-ava/reverb.md)

**29 December 2026 · Extension 1.50.** [Add or test a server in Options](edge-extension/README.md#add-a-tts-server-in-options). Eight presets include custom JSON POST. The [plan and checks](docs/plans/tts-server-options.md) cover the local database, explicit per-site selection, existing loopback route and live Piper test. Userscript 3.33 and the Windows helper protocol stay unchanged.

Next, compare affected and working ChatGPT profiles on one build (#19 and #21). Keep the first additional chat adapter (#20) behind that comparison. Use the [Lessac and Zoey trials](docs/Research/tts-speed-ava/backend-matrix.md) to choose matched listening rates for #35. No change to the Ava default or server rate limit.

Start with the [next Z Code implementation plan](docs/plans/tts-zcode-next.md). See the [previous handoff](docs/plans/tts-zcode-handoff.md), [Ava measurements](docs/Research/tts-speed-ava/README.md) and [decision 0002](docs/decisions/0002-ava-speed-ceiling.md).

Status (2026-12-28):
- Shipped: afee2b2 finds sentence ends on the cleaned text while a reply streams, so the third reply in one tab no longer waits for generation to end (extension 1.37, userscript 3.25).
- Shipped: e49129e stops reading with a notice when a browser-voice utterance ends without starting, as in a muted tab, instead of skipping the reply in silence (extension 1.38, userscript 3.26).
- Reviewed: an independent review of both commits found no code defect; the test gaps it found are closed in 445454e and 80801aa.
- Decided: Ava speaks at 2x at most through Edge, measured twice. Other online natural voices were not measured. Caps, voice choice and routing are unchanged.
- The owner reported live passes for cross-profile playback (#29), double-click seeking (#30), sequential reply streaming (#31) and recovery after unmuting. Both builds, 21 root scripts, the native host suite and 15 isolated Edge checks passed. The live report did not identify every profile, build or voice tested.
- On 27 December, extension 1.41 and userscript 3.29 completed #6, #7, #10, #11 and #26–#28. A failed server sentence now waits for explicit retry. Update the Windows helper with the extension to keep a pending alert from restarting a failed read.
- On 28 December, extension 1.48 and userscript 3.32 on the working branch include observer and diagnostics parity, checked saves with retry, readable overlay controls, scrolling fixes, searchable Options and source-aware recovery. #18, #22, #23, #32, #33, #34 and #36 are closed. Use the matching Windows helper.
- #19 and #21 have isolated Edge coverage for startup, paste and late sync. The live profile comparison remains. #35 has [local timing measurements](docs/Research/tts-speed-ava/README.md#explicit-local-voices-on-28-december-2026) and needs listening checks. Keep #20 behind ChatGPT verification.
- Open: a faster local backend, items 1 to 3 in decision 0002.
