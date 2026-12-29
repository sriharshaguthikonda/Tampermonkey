# Faster neural speech on Windows

28 December 2026 · [original Edge timing data](README.md) · [selection and release plan](../../plans/tts-2026-12-28.md)

**Keep US Ava Online at 2×.** The 28 December trials covered the original reader protocol. On 29 December the [Options server editor](../../plans/tts-server-options.md) passed a live Piper HTTP check. The Phonon preset omits speed. Its server contract has fixture coverage only. No persistent voice service was activated.

## 29 December · Windows CPU comparison

Two passages from the Phonon check below. Each duration is in seconds. Each fraction counts exact machine transcripts out of two clips, ignoring case and non-alphanumeric characters.

| Rate requested | Lessac short / names | Lessac matched | Zoey short / names | Zoey matched |
| --- | --- | --- | --- | --- |
| 1× | 4.621 / 11.076 | 2/2 | 4.960 / 11.520 | 2/2 |
| 2× | 3.042 / 7.012 | 1/2 | 2.484 / 5.760 | 2/2 |
| 2.5× | 2.728 / 6.362 | 2/2 | 1.984 / 4.615 | 0/2 |
| 3× | 2.519 / 5.805 | 1/2 | 1.662 / 3.845 | 0/2 |

Piper HTTP 1.9.3 synthesized `en_US-lessac-medium` through a temporary loopback server, with `length_scale = 1 / rate`. The table reports median WAV duration from three POSTs per cell. At a requested 3×, the measured speedup over its own baseline was **1.83× and 1.91×**. The isolated Edge test with this same model covered discovery, preview, selection, sentence decoding, source start and stop with muted output.

Phonon 31M Zoey ran once per passage with the Windows x64 ptts 0.10.2 CLI, four CPU threads, English, seed 35, all rewrites and checkpoint `gradium/phonon-31m-en@92741c5b07d085ff840e26fea8ce43110b87852f`. FFmpeg `atempo` produced the faster clips offline. These are playback experiments. The extension sends no speed parameter for Phonon.

Whisper base (openai-whisper 20250625, CPU, English, temperature 0, no previous context, FP32) checked the first clip of each condition. A truncated negative control failed as expected. Equal settings yielded different speaking speeds. These samples cannot rank intelligibility across engines or establish human comprehension. Rates above 2× were tested outside the extension. Keep the existing server guard. For #35 compare listening, clipping, skipped words and pause latency at matched delivered rates before changing defaults.

## Can the same Microsoft voice go faster?

Both saved Edge 159 runs passed all 34 validity checks on replay. The 102-word passage took 20.144 and 20.160 seconds at 2×, then 20.135 and 20.146 seconds at 3×. That is roughly 304 words per minute either way. The shorter passage also plateaued at requests up to 4×. The recordings were muted. These measurements establish elapsed time and word-event coverage only.

| Route | What the existing implementation actually changes | Decision |
| --- | --- | --- |
| Edge Web Speech | The reader already sets [utterance rate](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisUtterance/rate). Raising it produced no material increase above 2× in the [two runs](README.md). | Keep the selected voice. Report the submitted rate and the measured plateau separately. No verified built-in switch was found. |
| Microsoft Azure Speech | [Microsoft documents](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-synthesis-markup-voice) a typical rate range of 0.5 to 2 and an audio-duration range of half to twice the original. The [SDK](https://raw.githubusercontent.com/microsoft/cognitive-services-speech-sdk-js/master/src/sdk/SpeechSynthesizer.ts) has audio and word boundaries. | A separate authenticated service. Its SSML limits cannot establish the implementation of Edge Web Speech. |
| Edge wrappers | [OpenAI Edge TTS](https://raw.githubusercontent.com/travisvn/openai-edge-tts/main/app/tts_handler.py) translates speed into a rate request. [edge-tts](https://raw.githubusercontent.com/rany2/edge-tts/master/src/edge_tts/communicate.py) reads boundary events. [NaturalVoiceSAPIAdapter](https://raw.githubusercontent.com/gexgd0419/NaturalVoiceSAPIAdapter/master/NaturalVoiceSAPIAdapter/TTSEngine.cpp) translates a SAPI rate into prosody. | None supplies a controlled US Ava benchmark showing a higher delivered rate through Web Speech. |
| Independent playback | [Direct Audio](https://raw.githubusercontent.com/sguzman/edge-tts/main/src/content/direct-audio-engine.js) requests normal speed and changes playbackRate with pitch preservation. Its [controls](https://github.com/sguzman/edge-tts/blob/main/docs/DIRECT_AUDIO.md) go to 8×. [Sonic](https://raw.githubusercontent.com/waywardgeek/sonic/master/sonic.c) can change the tempo of supplied samples. | Requires a separate source of audio and a playback clock. An 8× control does not establish intelligibility. No unofficial endpoint, capture or cloud fallback was added. |

## Existing high-speed benchmarks to reuse

| Evidence | What it measures | How to use it |
| --- | --- | --- |
| [Syrdal et al., INTERSPEECH 2012](https://www.isca-archive.org/interspeech_2012/syrdal12_interspeech.pdf) | 355 adults, eight synthesis systems and a human reference. Ten semantically unpredictable sentences at each of six rates up to 450 WPM. Transcription errors increased with speed and differed by system. | Use the existing [SUS generator](https://github.com/ecooper7/SUSgen) and score omissions, substitutions and insertions at matched delivered WPM. The engines predate today's neural voices. |
| [Bragg et al., CHI 2018](https://wildlab.cs.washington.edu/Publications_files/Bragg_CHI2018.pdf) | Listening by answering spoken questions. Mean measured rates were 309 WPM overall, 334 for visually impaired participants and 297 for sighted participants. | Use comprehension alongside transcription. These means are neither a target nor a ceiling for an individual listener. |
| [English and German time-compression study](https://www.cstr.ed.ac.uk/downloads/publications/2014/salb_IS14.pdf) | In the English condition, synthesizing at the normal rate and compressing afterward gave the best word recognition across the tested speeds. Results varied by speaker and language. | Compare separately controlled playback against direct synthesis at the same elapsed duration. The result cannot be transferred to Ava without a listening test. |
| [VoXtream2 test set](https://huggingface.co/datasets/herimor/voxtream2-test) and [paper](https://arxiv.org/html/2603.13518) | 62 speakers, matched prompts at about 2.0, 4.0 and 5.6 syllables per second, with static and dynamic rate tests. | Reuse these prompts for rate control. A syllable rate of 5.6 is different from 5.6× playback. |
| [Seed-TTS eval](https://github.com/BytedanceSpeech/seed-tts-eval) and [Open TTS leaderboard](https://github.com/huggingface/open-tts-leaderboard) | Reference implementations for recognition and voice-quality comparisons. | Compare matched transcripts, languages, voices, normalization and recognizers. Default-speed results alone cannot rank fast listening. |

I found no public controlled listening study of this exact US Ava voice via Edge above 2×. Use the existing benchmarks above before building another test harness.

## Selection matrix

The ordering prioritizes Windows usability, measured speech accuracy, speech-rate control, word timing and integration effort. Only the Phonon 31M rows below were synthesized on this computer. Published figures from different test sets are not directly comparable.

| Model and voice | Accuracy evidence | Windows and acceleration | Timing and rate controls | Fit |
| --- | --- | --- | --- | --- |
| [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en) · Zoey, Harper, Everly, Hadley | Local results below. Zoey was fastest on both samples. | Verified x64 CPU, no GPU needed. Apache-2.0 checkpoint. | Streaming samples. [Official server](https://raw.githubusercontent.com/gradium-ai/xn-ptts/main/ptts-openai-server/src/speech.rs) rejects speeds other than 1 unless set to ignore speed. | Best immediate local trial. [Windows SAPI 5 build](https://onj.me/phonon/) is a separate option. Its voice set and Edge enumeration remain unverified. |
| [Reverb-TTS](https://huggingface.co/software-mansion/Reverb-TTS) · English female narrator | 297M derivative of the 613M OmniVoice model. No matched high-speed score. | Experimental [audio.cpp](https://raw.githubusercontent.com/0xShug0/audio.cpp/main/docs/models/reverb.md) lists CPU and Vulkan. No measured AMD latency. | Speed, duration and pace controls. Check the last syllable for clipping. | Closest new relative of OmniVoice. Try a preset first. Requires its own runtime. |
| [NeuTTS Mini 1](https://huggingface.co/neuphonic/neutts-mini-1) | Publisher reports 1.07% WER for built-in English voices in its cited benchmark. | Windows x64 CPU. Model access requires agreement. | [Streams audio with words](https://raw.githubusercontent.com/neuphonic/neutts/main/neutts/neutts_mini.py). No verified 3× intelligibility result. | Best candidate for synchronized highlights. Gated weights were not downloaded. |
| [Phonon 13M](https://huggingface.co/gradium/phonon-13m-en) | [Gradium](https://huggingface.co/blog/phonon-small) reports 1.83% versus 2.08% for 31M on its own difficult sentences. | Smaller model. Gated CC BY-NC 4.0 weights. | Check output speed and word timing independently. | Promising accuracy trial after license review. |
| [OmniVoice.cpp](https://github.com/ServeurpersoCom/omnivoice.cpp) | Reference family for a familiar sound. No new listening measurement. | Windows CPU or Vulkan. | [Server](https://raw.githubusercontent.com/ServeurpersoCom/omnivoice.cpp/master/src/tts-server.h) can return mono 24 kHz PCM. | Different routes. Matching audio alone does not make a drop-in. |
| [ZONOS3 Mini](https://github.com/Zyphra/ZONOS3-Mini) | No matched local score. | [GGML route](https://raw.githubusercontent.com/Zyphra/ZONOS3-Mini/main/servers/ggml/README.md) supports Vulkan integrated graphics and CPU. | Speaking-rate buckets and phoneme control. | Candidate for pronunciation tests. Needs protocol and format checks. |
| [KittenTTS 2](https://github.com/KittenML/KittenTTS) · Bella, Luna, Rosie | Many [preset voices](https://raw.githubusercontent.com/KittenML/KittenTTS/main/docs/voices-and-expression.md). No matched score. | [Windows CPU](https://raw.githubusercontent.com/KittenML/KittenTTS/main/README.md). | Check timestamps and achieved WPM before use. | Lower priority until a matched listening comparison. |
| [VoXtream3](https://github.com/herimor/voxtream) | Research control for dynamic speed. | Published GPU performance does not establish Windows AMD latency. | [Syllable-rate control](https://raw.githubusercontent.com/herimor/voxtream/main/README.md). | Useful as a reference for rate changes within a sentence. |

### Local Phonon 31M check

Each cell in the timing columns gives milliseconds to first returned samples, milliseconds to complete synthesis, then seconds of generated audio. Medians of three warm CPU runs per passage after one warm-up per voice. The first sample time excludes model loading, audio playback and reader buffering.

| Voice | Short sentence | Names and numbers | 1× | 2× | 2.5× | 3× |
| --- | --- | --- | --- | --- | --- | --- |
| Zoey | 49 / 905 / 4.96 | 44 / 1895 / 11.52 | 2/2 | 2/2 | 0/2 | 0/2 |
| Harper | 74 / 999 / 4.96 | 76 / 2302 / 11.52 | 2/2 | 2/2 | 1/2 | 0/2 |
| Everly | 49 / 999 / 5.52 | 48 / 2039 / 12.16 | 2/2 | 2/2 | 0/2 | 0/2 |
| Hadley | 46 / 1084 / 5.60 | 53 / 2403 / 12.64 | 2/2 | 1/2 | 0/2 | 0/2 |

The counts show how many of two clips Whisper base transcribed exactly after ignoring case and punctuation. The 2.5× Harper match was the names and numbers passage. Time punctuation was ignored, so 9-15 and 915 both count as 9:15. This small playback check cannot distinguish a synthesis problem from a recognition error, establish pronunciation, or measure human comprehension.

- Short sentence — The quiet library has a small window overlooking the trees beside a winding river path.
- Names and numbers — On April 12, Dr. Patel recorded 37.5 degrees. The next appointment is at 9:15 on Tuesday. Please bring the cardiology report and the ultrasound images.

Reproduce a sample with [ptts 0.10.2](https://pypi.org/project/ptts/0.10.2/) and the [upstream CLI](https://raw.githubusercontent.com/gradium-ai/xn-ptts/main/ptts-pyo3/python/ptts/__main__.py) in an isolated environment.

~~~powershell
python -m ptts --model hf://gradium/phonon-31m-en@a924866d9e6e2ad91fc3c797d3ef28587f021026 --lang en --voice Zoey --device cpu --rewrites all --seed 35 "The quiet library has a small window overlooking the trees beside a winding river path." -o zoey.wav
~~~

The timing run used the streaming Python API, float32 CPU inference and 24 kHz mono output. Each first render was saved as PCM16. FFmpeg applied atempo 2, 1.25 followed by 2, or 1.5 followed by 2. Whisper base ran on CPU in English with temperature zero and no previous-text conditioning. A deliberately truncated clip failed transcription matching. An unknown voice failed to load. All generated samples were finite with no full-scale saturation.

## Reader compatibility

The extension expects a loopback GET /v1/voices with an array of id, name and language, then POST /v1/tts with text, voice, speed and format pcm_24k_16bit. It buffers signed mono PCM, defaults to 24 kHz and reads X-Audio-Sample-Rate. The existing request timeout is 12 seconds, concurrency is two and speed is capped at 2×. The userscript's optional server instead returns a JSON audioUrl. The [Phonon server](https://raw.githubusercontent.com/gradium-ai/xn-ptts/main/ptts-openai-server/src/main.rs) and [OmniVoice.cpp](https://raw.githubusercontent.com/ServeurpersoCom/omnivoice.cpp/master/src/tts-server.h) use different OpenAI-style routes. Preserve cancellation and seek offsets before considering any adapter.
