# TTS speed measurement: Microsoft Ava Online (Natural)

Decision: [0002 — Ava speed ceiling](../../decisions/0002-ava-speed-ceiling.md). Run 1: 2026-12-24T21:13Z. Run 2: 2026-12-25T06:10Z.

[Compare the Windows neural engines and published high-speed listening benchmarks](backend-matrix.md).

## Question

Can "Microsoft Ava Online (Natural) - English (United States)" read faster than 2x in Edge through window.speechSynthesis?

## Method

native-host/bench-ava.cjs. Isolated headless Edge 159.0.4402.78 on Windows x64, fresh profile, voice chosen by the extension's own resolver, speech started from a real click on a loopback page, machine kept silent (--mute-audio and volume 0.00001). Two runs, 34 of 34 samples valid in each: [ava-bench-20261224-210711.json](ava-bench-20261224-210711.json) (run 1) and [ava-bench-20261225-060421.json](ava-bench-20261225-060421.json) (run 2).

Passages: S is 15 words. L is 102 words. P is 17 words with two commas. Q is the same 17 words without commas. T is the L text as five sentences.

## Validity rule

A sample counts only with start, every word boundary in ascending order, end and no error.

Validity is re-checked from the stored events with the benchmark's report mode, and the tables below come from that. Run 1 was produced before the benchmark's word counter was fixed, so the `valid`, `invalidReason`, `words` and `summary` fields stored in that file report no word events. Its `boundaries` arrays are complete: 15, 102 or 17 entries per trial, as the passage requires. Run 2 is self-consistent.

## Results

Start to end in ms, median with min..max. Three samples per cell except L at 1x (one sample).

| Requested rate | S run 1 | S run 2 | L run 1 | L run 2 |
| --- | --- | --- | --- | --- |
| 1x | 5618 (5607..5622) | 5629 (5612..5647) | 40160 | 40176 |
| 1.5x | 3791 (3767..3807) | 3779 (3777..3786) | not run | not run |
| 2x | 2859 (2850..2876) | 2894 (2870..3012) | 20144 (20133..20202) | 20160 (20138..20161) |
| 2.5x | 2850 (2850..2861) | 2864 (2858..2898) | not run | not run |
| 3x | 2847 (2843..2868) | 2858 (2851..2860) | 20135 (20128..20150) | 20146 (20130..20162) |
| 4x | 2858 (2856..2860) | 2869 (2860..2884) | not run | not run |

Every requested rate from 2 up takes the same time as 2x, so Ava speaks at 2x at most.

First word to last word: S takes 2365 ms at 2x and 2364 ms at 3x in run 1, 2373 and 2372 in run 2. L takes 19624 and 19623 in run 1, 19619 and 19617 in run 2.

Effective speed D(1)/D(r) is 1.95 to 1.99 for every requested rate from 2 up. The gain of 3x over 2x is 0.4 percent in run 1 and 1.2 percent in run 2, inside the spread of the 2x samples.

The live-profile runs recorded in the handoff agree: 5808 ms at 1x, 2849 at 2x, 2849 at 3x, 2868 at 4x and 2878 at 5x.

## Pause budget at 2x

- Two commas cost 303 ms in run 1 and 306 ms in run 2 (P minus Q), 9.2 percent of P.
- Silence before the first word and after the last is 480 to 540 ms per utterance.
- Five sentences queued as five utterances take 21490 to 21813 ms against 20144 to 20160 ms for one utterance of the same 102 words. Each of the four joins costs 148 to 396 ms. Removing every join would save 3.3 to 4.6 percent.
- A true 3x reading of S takes 1873 ms in run 1 and 1876 ms in run 2. S at 2x takes 2859 and 2894 ms. So 986 to 1017 ms (34 to 35 percent) would have to leave one utterance that contains no comma. That is more than all the non-word time in it.

## Sources

- Microsoft Learn, "Speech synthesis markup language (SSML)": prosody `rate` "should be within 0.5 to 2 times the original audio"; "Text to speech limits or substitutes values that aren't supported." https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-synthesis-markup-structure
- Chromium main, read 2026-12-25: `attribute float rate` in third_party/blink/renderer/modules/speech/speech_synthesis_utterance.idl; TtsControllerImpl::UpdateUtteranceDefaults in content/browser/speech/tts_controller_impl.cc only substitutes defaults for unset values; none of the files read limits the rate to 2. The online natural voices are not part of the open code, so the 2x bound sits in Microsoft's online-voice path.

## Limits of this evidence

Isolated headless Edge on one machine in one day; neutral synthetic passages; direct utterances, not the reader's UI; no listening test; Edge 159 only; Ava only, no other online voice.

## Files

- ava-bench-20261224-210711.json: run 1
- ava-bench-20261225-060421.json: run 2
- native-host/bench-ava.cjs: benchmark tool
- native-host/diag-speech-events.cjs: one utterance in eight launch variants, used to check that word events arrive

## Rerun

```powershell
$env:PLAYWRIGHT_PATH = '<existing playwright package directory>'
node native-host/bench-ava.cjs            # rate sweep, commas, queued sentences; writes docs/Research/tts-speed-ava/ava-bench-<stamp>.json
node native-host/bench-ava.cjs --report docs/Research/tts-speed-ava/ava-bench-20261225-060421.json   # re-check a saved run from its events; no browser
node native-host/diag-speech-events.cjs   # one short utterance in eight launch variants; shows start, word and end counts
```

Both runs re-check to 34 of 34 valid. The benchmark keeps the machine silent. The diagnostic drops that safeguard in two of its eight variants, so run it where a brief sound is acceptable. Online natural voices appear only with the launch recipe built into the two scripts.

## Explicit local voices on 28 December 2026

Edge 159.0.4402.78 on Windows x64, local Web Speech, muted. The test selected the exact voice and checked the reader's resolved URI before speaking. Each cell below gives the median of three trials of the same 15-word passage. All 30 trials produced start and end events and 15 strictly ordered word boundaries. Sentence events were excluded. Dispatch latency is separate from speech duration.

| Requested and applied | David duration (ms) | David dispatch (ms) | James duration (ms) | James dispatch (ms) |
| --- | ---: | ---: | ---: | ---: |
| 1× | 5723.3 | 56.6 | 6333.6 | 54.4 |
| 2× | 3164.8 | 54.5 | 3680.8 | 60.6 |
| 2.25× | 2857.2 | 58.4 | 3311.3 | 53.8 |
| 2.5× | 2587.3 | 52.6 | 2969.1 | 60.6 |
| 3× | 1895.3 | 54.7 | 2136.4 | 51.1 |

At a request of 3× the baseline duration divided by the trial duration gives 3.02× for Microsoft David (United States) and 2.96× for Microsoft James (Australia). A separate single 102-word trial on 27 December took 22.95 s and 13.02 s for David at 2× and 3× respectively. James took 23.68 s and 16.56 s. These are passage-specific measurements. Each new reading reports its actual requested and applied rates separately from this reference.

A separate muted control paused at the third word. The browser reported paused while more events arrived. At 1.6 seconds the count was five at 1× and nine at 3× on both voices. It remained unchanged for another 1.4 seconds. On resume the indices increased in order. Cancel followed by a seek to a known word produced the intended suffix with no obsolete boundaries and nonempty highlight ranges. This cannot establish audible pause latency, clipping or intelligibility. Keep #35 open for listening. The server still has its own 2× limit. The optional userscript URL backend supplies no applied rate.

```powershell
foreach ($voice in 'Microsoft David -','Microsoft James -') {
    node native-host/bench-ava.cjs --voice $voice --short-only --rates 1,2,2.25,2.5,3 --pairs 3 --out "$env:TEMP/$voice.json"
    node native-host/bench-ava.cjs --report "$env:TEMP/$voice.json"
}
```
