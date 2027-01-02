# Reverb and reusable voices for the reader

2 January 2027 · [Trial plan](../../plans/tts-reverb.md) · [Existing benchmark](backend-matrix.md)

**Recommendation.** Start with the existing Edge OpenAI-compatible profile and the Windows audio.cpp server. It has the shortest documented path from a local reference recording to a reusable voice name. Retain the current Ava route for the exact voice. Defer provider changes until the selected binary has actually spoken through Edge. Defer cloning Ava separately pending evidence of permission and a listening test.

## What carries over

The phone workflow is consistent with [CloneTTS](https://github.com/sipeter/CloneTTS). Its [December 0.9.2 documentation](https://raw.githubusercontent.com/sipeter/CloneTTS/v0.9.2/README.md) credits ZipVoice and describes a 1–3 second recording, a transcript, a voice alias and ZIP backup. The exact installed engine and contents of any backup are unknown. Check locally for the original permitted recording and transcript before recording again. A ZIP, speed-trained checkpoint or embedding cannot be assumed interchangeable across engines.

**What to recover first.** Look for clean audio and the words actually spoken. A one-second phone sample falls short of [Reverb's recommended 3–10 seconds](https://raw.githubusercontent.com/software-mansion-labs/Reverb-TTS/main/docs/usage.md). Choose a longer authorized source if available. The Windows [voice library](https://raw.githubusercontent.com/0xShug0/audio.cpp/v0.9.9/app/server/README.md) can hold a WAV and transcript locally. Only the voice name needs to travel with the requested text. Each compatible engine can then build its own representation from the same source.

| Engine | What can be reused | Practical limit |
| --- | --- | --- |
| [Reverb Python](https://raw.githubusercontent.com/software-mansion-labs/Reverb-TTS/2c72a7f9e9b7e8c9540d8823c7a8ef8833fd8346/reverb_tts/tts.py) | A 3–10 second single-speaker clip plus an exact transcript. `Voice.save` stores codes and text in a model-specific NPZ. No training run required. | No verified NPZ import in either C++ server. Keep the clip and text private. |
| [Pocket TTS](https://github.com/kyutai-labs/pocket-tts/blob/main/docs/CLI%20Commands/export_voice.md) | Audio alone can become a reusable safetensors state for compatible weights. | [Cloning weights](https://huggingface.co/kyutai/pocket-tts) require access conditions and lawful consent. [Native HTTP](https://raw.githubusercontent.com/kyutai-labs/pocket-tts/04646ed0edc57442c3b5bb1d3465c4b8e9e31d17/pocket_tts/main.py) accepts form fields at `/tts`. Test audio.cpp's [Pocket configuration](https://raw.githubusercontent.com/0xShug0/audio.cpp/v0.9.10-preview/examples/server/pocket-tts.json) for JSON compatibility. |
| [Kokoro](https://raw.githubusercontent.com/hexgrad/kokoro/dfb907a02bba8152ca444717ca5d78747ccb4bec/kokoro/pipeline.py) | Keep earlier speed calibration, eval passages and permitted comparison renders. | The stock pipeline expects a tensor pack indexed by phoneme length. It does not expose the same reference-audio interface. |
| [ZipVoice](https://github.com/k2-fsa/ZipVoice) | Reference audio and text, with CPU ONNX and Distill options for a phone-like control. | Check quality before quantizing. [Weights](https://huggingface.co/k2-fsa/ZipVoice) carry noncommercial terms. CloneTTS backup compatibility is unverified. |

**Ava specifically.** The [measured voice](README.md) is Microsoft Ava Online (Natural), US English. [Azure lists en-US-AvaNeural](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support). Matching the name alone does not prove identical audio. [Microsoft's Azure terms](https://www.microsoft.com/licensing/terms/en-US/product/MicrosoftAzure/all) distinguish use of generated speech and permissions for custom voices. They do not establish permission here to copy Edge Ava into another engine. Keep the original voice available. Test the mechanism with a separately authorized speaker and compare naturalness against live Ava.

## First trial

| Candidate | Evidence and decision |
| --- | --- |
| **[audio.cpp v0.9.9](https://github.com/0xShug0/audio.cpp/releases/tag/v0.9.9)** | [Reverb server](https://raw.githubusercontent.com/0xShug0/audio.cpp/v0.9.9/docs/models/reverb.md) supports stock voices and speed. [Request handling](https://raw.githubusercontent.com/0xShug0/audio.cpp/v0.9.9/app/server/server_protocol.cpp) resolves a WAV basename under `voice_dir` with its transcript from `prompt_text`. [Reverb session](https://raw.githubusercontent.com/0xShug0/audio.cpp/v0.9.9/src/community_models/reverb/session.cpp) rejects missing text, caches the reference in memory and validates the preset. Private references stay server-side. The engine is experimental. Verify binary capabilities before relying on it. |
| **[llama.cpp v1.3.0](https://github.com/ggml-org/llama.cpp/releases/tag/v1.3.0)** | Fallback for stock voices. [Server source](https://raw.githubusercontent.com/ggml-org/llama.cpp/v1.3.0/tools/server/server-context.cpp) exposes `voices` at `/props` and WAV via `/v1/audio/speech`. A named preset conflicts with an explicit reference. [Reverb notes](https://raw.githubusercontent.com/ggml-org/llama.cpp/v1.3.0/docs/multimodal/tts.md) warn about unexpanded numbers and symbols. Keep speaker audio out of JSON templates. |
| **[LM Studio](https://lmstudio.ai/docs/developer/openai-compat)** | The existing server rejected both speech routes in the local check below. [lms-speaks](https://lmstudio.ai/gregory-492/lms-speaks/files/README.md) documents OS speech and future model integration. Reconsider if native speech support ships. |
| **[OmniVoice.cpp](https://raw.githubusercontent.com/ServeurpersoCom/omnivoice.cpp/master/src/tts-server.h)** | Explicit registration, list and removal under `/v1/audio/voices`, WAV output when requested. Its speech parser does not read speed. Test persistence and delivered rate. [OmniVoice weights](https://huggingface.co/k2-fsa/OmniVoice) are noncommercial. |
| **[Qwen3-TTS 0.6B Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base)** | Additional short-reference comparison, with Apache-2.0 weights. Verify the chosen runtime's speech-rate support and resource use. |

For audio.cpp use the Windows x64 CPU ZIP, then Vulkan if needed. Pair with [JRufer Q8](https://huggingface.co/JRufer/Reverb-TTS-GGUF) at revision `180f437fe7970f1cb2a5e09bea4c168ee67899e0` (875,481,472 bytes). Compare F16 if fidelity is marginal. [Discovery](https://raw.githubusercontent.com/0xShug0/audio.cpp/v0.9.9/app/server/README.md) can omit native GGUF presets. Enter the exact ID manually and test with a second voice because the female narrator is also the default. For the fallback use [b13865](https://github.com/ggml-org/llama.cpp/releases/tag/b13865), the same commit as v1.3.0, with [ggml-org Q8 and its F16 projector](https://huggingface.co/ggml-org/Reverb-TTS-GGUF) at `706226c697997cf13153342a684eb642b7700a37`. Keep the two package formats separate.

Compare downloaded SHA-256 values to the published metadata before running anything. These are registry values only.

| File | SHA-256 |
| --- | --- |
| audio-v0.9.9-bin-windows-x64-cpu.zip | `a1c073ad7432b6be30cea5c0067faeb474f53464fcc0bbc9a615c4bb1debfd52` |
| audio-v0.9.9-bin-windows-x64-vulkan.zip | `5e85e515f4d0e61bc4ed531633ace5c424e9ff502e826f8a1d202cba3dd91d2b` |
| reverb-tts-q8_0.gguf | `92edeef00d611151fccf6231e640f9029529d3058b447952ef0a3a58c8100b0e` |

## Quality, performance and cost

On the [Reverb authors' seven-language MiniMax comparison](https://huggingface.co/software-mansion/Reverb-TTS), Reverb had lower word error (1.03% vs 1.13%) and OmniVoice higher speaker similarity (0.833 vs 0.817). Their M4 Pro PyTorch batch-one results were 12.3× and 0.84× real-time generation respectively. [Kyutai](https://github.com/kyutai-labs/pocket-tts) reports about 6× on an M4 MacBook Air CPU. The devices, workloads and runtimes differ. None of those numbers measures listening speed, Ava similarity or Windows performance.

| Route | USD per 100k / 1M characters | Fit |
| --- | --- | --- |
| Existing Edge Ava | No new provider bill | Exact reference, online. [Measured plateau](../../decisions/0002-ava-speed-ceiling.md) near 2×. |
| Self-hosted | No API charge | Count energy, setup and contention. Reverb weights are CC BY-NC 4.0. Check the separate [Higgs codec terms](https://huggingface.co/bosonai/higgs-audio-v2-tokenizer). No redistribution proposed. |
| [Azure S1 East US](https://prices.azure.com/api/retail/prices?$filter=armRegionName%20eq%20%27eastus%27%20and%20productName%20eq%20%27Azure%20Speech%27%20and%20meterName%20eq%20%27S1%20Neural%20Text%20To%20Speech%20Characters%27) | $1.50 / $15 | Closest named hosted reference. [F0](https://azure.microsoft.com/en-us/pricing/details/speech/) separately lists 500k neural characters monthly. [SSML](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech) needs a different request format. |
| [Inworld pay as you go](https://inworld.ai/pricing) | Flash $1.50 / $15, TTS-2 $2 / $20 | [Compatible WAV API](https://docs.inworld.ai/tts/openai-compatibility) rejects speeds above 1.5× and advises server-side keys. [Cloning](https://docs.inworld.ai/tts/instant-voice-cloning) requires rights. |
| [ElevenLabs API](https://elevenlabs.io/pricing/api) | Flash/Turbo $4 / $40, v3 $8 / $80 | Existing preset. Verify account entitlements, rate range and [reference permission](https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/instant-voice-cloning) first. |

These are usage comparisons before taxes, discounts, subscriptions and free allowances. Hosted synthesis sends text off the device. No hosted trial or new account is assumed.

## Local checks and research limits

- On 2 January 2027, LM Studio 0.4.32 returned 200 and a JSON unexpected-endpoint error for GET `/v1/audio/voices` and empty POST `/v1/audio/speech`, matching a deliberately invalid POST. The model list responded normally. No speech request contained text. Standalone build 10991 (`930e2fa59`) predates the [Reverb merge](https://github.com/ggml-org/llama.cpp/pull/34638).
- On reader commit `46947f1` with Node 22.14.0, `node test_server_profiles.js`, `node test_server_slots.js` and `node test_server_playback.js` passed. A separate in-memory check used the existing `TTSServers.body` and `voices` functions with the Reverb preset ID, WAV and a synthetic voices array. Plain HTTP to a non-loopback address was rejected. The phone's own loopback URL would point at the PC if used directly on Windows.
- Searched GitHub repositories, code, issues, PRs, forks, skill files, the MCP registry, npm, PyPI, crates.io, Hacker News and provider documentation. Two fast patent-workflow searches returned 18 and 21 matches before ranking. Changing to speaker prompt caching, reference libraries and read-aloud servers found no further integration class after following native servers, wrappers and the phone engine. npm failed twice in the wrapper and worked directly. ecosyste.ms returned 402. Discarded two candidate links (401 on an unverified Pocket conversion and 404 on an old ZipVoice link). Retained candidate URLs returned HTTP 200.
- The [landscape](../landscape.yaml) keeps both decisions deferred. No runtime install, model download, trial synthesis, speech upload, browser-profile edit or listener score is part of this research.
