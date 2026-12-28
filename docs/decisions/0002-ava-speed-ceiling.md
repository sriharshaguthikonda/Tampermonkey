# 0002 — Ava speed ceiling: US Ava Online in Edge 159

Status: accepted 2026-12-25. Plan: [docs/plans/tts-zcode-handoff.md](../plans/tts-zcode-handoff.md). Evidence: [docs/Research/tts-speed-ava/README.md](../Research/tts-speed-ava/README.md).

## Decision 1 — US Ava Online plateaued near 2× in Edge 159

Two muted Web Speech runs returned nearly identical times from 2× through 4× on the short passage. The long passage was tested up to 3×. The [December 28 review](../Research/tts-speed-ava/backend-matrix.md) found no verified Web Speech switch for a higher effective speed. Azure SSML documentation describes a different interface.

| Backend | Ceiling | Basis |
| --- | --- | --- |
| Microsoft US Ava Online | about 2.0x | measured twice in Edge 159 |
| Local Microsoft David (US) and Microsoft James (Australia), selected explicitly, extension only | asks for up to 3.0x | 774ce10; the effective speed above 2x was never measured |
| Other browser voices | the configured rate, 1.6x for voices treated as unstable | 40-voice.js |
| Local server path | 2.0x | enforced in 70-auto-read.js and again in background.js |
| A local model behind the server path | not part of this measurement | see "What unlocks a faster local backend" |

Of the online voices, these runs measured only US Ava Online. Other voices and later browser versions need their own measurements.

## Decision 2 — preserve explicit voice choices and caps

Automatic browser selection prefers the measured US Ava Online over similarly named voices. Explicit choices and speaker mappings retain priority. Both server guards stay at 2x until a controlled backend-specific test proves safe support.

## Decision 3 — what is deferred and why

- Bounded sentence merging: two or three complete sentences already available in one utterance. Worth at most 3.3 to 4.6 percent on the fixture. Needs per-sentence offsets, word events to keep a resume position inside the merged utterance, no merging without word events, and never across the streamed piece end. It changes coordination behaviour and needs a setting, which the UI freeze does not allow. Close the queueFromIndex parity gap first.
- Comma trimming: 9.2 percent on a sentence with two commas, nothing on comma-free text, and it changes the text sent to the voice. An experiment at most.
- Clamping the requested rate to 2 for online voices inside the extension: nothing audible changes, because 2x, 3x and 4x durations are equal. Optional cleanup, not a speed gain.

## Rejected

- A native Edge rate above 2x as effective speed: hard clamp measured twice and documented by Microsoft.
- Punctuation tricks, SSML through speechSynthesis, repeated speak() calls: no documented mechanism, and a true 3x needs 34 to 35 percent out of an utterance that contains no comma, more than all its non-word time.
- Capturing system audio or other tabs, then time-stretching: barred by the owner; window.speechSynthesis exposes no audio.
- Unofficial speech services inside the extension: barred by the owner; private chat text would leave the machine.
- Substituting another voice to go faster: barred by the owner.
- Raising the two server guards now: barred until a controlled backend-specific test exists.

## What would reopen this decision

- A measured Edge run in which a rate above 2 is shorter than 2x on the same voice and passage.
- Microsoft lifting the documented 0.5 to 2 bound for natural voices.
- Chromium exposing an audio stream or a seek for speechSynthesis.
- A measured result showing that David or James really speak above 2x (documents their ceiling; still not an Ava route).

## What unlocks a faster local backend

A local model is the only route beyond 2x. The server guards move only after these pass, in this order.

1. A checkpoint that synthesizes correctly at 1.0. Check: a valid WAV with the intended timbre and no NaN.
2. Training or test data above 2.0, or a written decision that 2.0 is the data ceiling. Check: the dataset manifest shows files above 2.0.
3. A measured intelligibility result at 2.25x, 2.5x and 3x. Check: a documented result per speed.
4. An adapter server for the existing contract: GET /v1/voices and POST /v1/tts returning streamed 16-bit mono PCM at 24000 Hz, within the 12000 ms timeout and 2 concurrent requests, with word timing or none. Check: a curl against the contract, then playback through the extension with correct highlights.
5. A backend-specific speed cap replacing both 2x guards, only after item 3 passes. Check: test_local_voice_speed.js updated; both guards move together or the lower one wins.

## Follow-up parity gaps

- The extension's queueFromIndex lacks the userscript's stream cap (`maxIndex = this.replyStream ? startIndex : ...`), so lookahead paragraphs are queued and cancelled while a reply streams.
- The 3x allowance for David and James exists only in the extension.

## Evidence

- Runs: [ava-bench-20261224-210711.json](../Research/tts-speed-ava/ava-bench-20261224-210711.json) and [ava-bench-20261225-060421.json](../Research/tts-speed-ava/ava-bench-20261225-060421.json). Tool: native-host/bench-ava.cjs. Both runs: 34 of 34 samples valid.
- Microsoft Learn, "Speech synthesis markup language (SSML)": prosody `rate` "should be within 0.5 to 2 times the original audio"; "Text to speech limits or substitutes values that aren't supported." https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-synthesis-markup-structure
- Chromium main, read 2026-12-25: `attribute float rate` in third_party/blink/renderer/modules/speech/speech_synthesis_utterance.idl; TtsControllerImpl::UpdateUtteranceDefaults in content/browser/speech/tts_controller_impl.cc only substitutes defaults for unset values; none of the files read limits the rate to 2. The online natural voices are not part of the open code, so the 2x bound sits in Microsoft's online-voice path.
- window.speechSynthesis gives a page no audio stream, no seek and no way to change an utterance after speak().
