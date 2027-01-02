# Reverb speech and Ava voice comparison

2 January 2027 · [Local pilot, prior art and costs](../Research/tts-speed-ava/reverb.md) · [Decisions](../Research/landscape.yaml)

**Edge 1.51 and userscript 3.34** support optional local Reverb speech. The `reverb-tts windows-reader-v2` decision is **ADAPT**. Both readers request a WAV at 1× and preserve pitch during playback. Request 2.3× or higher for the 2.25× ceiling. The browser estimates word positions from elapsed audio time. CPU synthesis can leave gaps between sentences. Spell out important numbers and symbols because the Windows renderer can mispronounce them.

Microsoft Ava Online (Natural), US English, remains the default. The trial used two stock narrators. Cloning Ava remains deferred under `tts-voice-match local-reference-v1` (**DEFER**) pending permission and a separate listening test.

## Windows setup

1. Check the [runtime, model and licence details](../Research/tts-speed-ava/reverb.md#first-trial). From the repository root, run `pwsh -File .\native-host\start-reverb.ps1 -Install` once. Omit `-Install` on later starts. The CPU server listens on `127.0.0.1:17864` and starts manually.
2. In Edge, open **Options → TTS servers → Add a server**. Choose **Reverb (local)** and use `http://127.0.0.1:17864/v1/audio/speech`. Test and save the preset. Under **Voice & audio**, choose `en_female_narrator` or `en_male_narrator_1` for the intended site. Reload and read a short passage. [Extension setup](../../edge-extension/README.md#local-reverb-speech)
3. For the userscript, start the server with `-ChatGPTOrigins` to allow the two ChatGPT web origins. On the intended HTTPS page, select a Reverb narrator and allow local network access if prompted. Set the rate to 2.3×, press **Shift+U** and click a paragraph. Use the loopback server without credentials. The Reverb route sends text in a POST body and receives WAV audio.

## Loading and memory

Both readers save launch choices locally and show the options to use on the next manual server start. Defaults are 16 CPU threads and a ten-minute idle timeout. Set `-IdleMinutes 0` to keep the model in memory after first use. The status button makes one text-free GET to the local `/v1/models` endpoint and reports whether Reverb is loaded. No model-management endpoint is enabled.

The [audio.cpp server settings](https://raw.githubusercontent.com/0xShug0/audio.cpp/v0.9.9/app/server/README.md) distinguish initial loading from idle unloading. The plain model command preloaded the weights. The launcher now uses `lazy_load: true` in a temporary config. In a separate CPU test with a five-second idle interval, the process started at 12.9 MiB with the model unloaded. Two short requests raised the working set to 1,428 and 1,430 MiB. After each idle period it fell to 17.5 and 17.9 MiB. The second request confirmed the model reloaded without a server restart.

## Evidence and remaining checks

- **Baseline.** The Windows CPU pilot used audio.cpp 0.9.9 and the pinned Q8 model. Both narrators produced distinct speech. An invalid voice ID returned HTTP 400. The earlier Edge 1.50 trial used the OpenAI-compatible profile.
- **Edge 1.51.** The final 16-thread launcher started with the model unloaded. The preset played the preview and rejected a JSON response. Both voices played three paragraphs in order at three rates with visible word progression before and after a browser restart. Relative to the normal run, the female narrator played at 2.14× and 2.20×, the male at 2.18× and 2.20×. These ratios measure the time from audio start to end. They exclude synthesis waits.
- **Long read.** A separate 16-thread CPU trial with precache on and a 2.25× playback rate started 111 numbered paragraphs in order over 604.9 seconds. Mean wait between paragraphs was 2.52 seconds, maximum 9.35 seconds. That gave **1.18× including waits**, below a sustained 2×. Other tests shared the CPU for part of the run. The sequence check measures playback order, not every spoken word. A background Options tab timed out during the following restart check. The final browser test brings it forward and checks the saved selection after restart.
- **Userscript 3.34.** A synthetic HTTPS page with local network permission exercised voice selection, model status, launch settings, Shift+U and a paragraph click. The real server delivered audio, the browser applied 2.25×, highlights moved and Escape stopped playback. Reload retained the choice and deselection disabled Reverb. Preflight allowed ChatGPT and rejected an unrelated origin. Verification of the installed userscript and the authenticated site's security policy remains open.
- **Regression checks.** Both builds, 28 root scripts, the native-host suite, the isolated Edge integration suite and the server editor checks passed. Cases include stale callbacks, precache off, cancellation, pause, resume, retry, malformed data, oversized WAV responses, legacy GET and remote destination rejection.
- **Listening.** Repeat the [Ava passages](../Research/tts-speed-ava/README.md) at 1× and 2× with live Ava and authorized comparisons. Keep #35 open for listener judgment. For a separate phone-style trial, obtain consent for the intended use and use 3–10 seconds of clean speech with an exact transcript. Keep both local and outside the repository and browser. Verify an alias on unseen text after restart. Missing clips, transcripts and removed aliases must fail clearly. Use an Ava reference only with specific permission.

## Repeating the browser checks

Set `PLAYWRIGHT_PATH` to the local Playwright package if necessary. Start the server with `-ChatGPTOrigins`, then run these from the repository root. The Edge test also supports `READER_TEST_REVERB_SOAK=1` for a ten-minute read.

```powershell
$env:READER_TEST_REVERB = 'http://127.0.0.1:17864/v1/audio/speech'
node native-host/test-server-options.cjs
node native-host/test-userscript-reverb.cjs
```

## Criteria for broader adoption

**First pronunciation check.** Compare “On 14 March, 2.5 kg cost $19.50” with the same sentence written out in words. Verify the date, decimal, unit and amount in both. The [Python runtime](https://raw.githubusercontent.com/software-mansion-labs/Reverb-TTS/main/docs/usage.md) expands text before synthesis. Test each Windows server independently. If only the written-out sentence passes, investigate text preparation before changing the voice or training a model.

| Check | Evidence required before calling it working |
| --- | --- |
| Fresh load | Exact runtime, model revision, CPU or GPU backend and voice ID. Valid audio in preview **and** site reading after restart. A server response or a cached preview alone cannot pass. |
| Reading | Use short, long and punctuation passages plus dates, decimals, units, acronyms and unfamiliar names. Check the last syllable, omitted or repeated words, voice drift, highlighting and sentence boundaries. Require one uninterrupted ten-minute read with no lost or reordered sentences. |
| Controls | Pause, resume, seek, replace and stop during fetch and during sound. No stale audio. Turn precache off and confirm no future text is sent. Disconnect, time out, return malformed audio or HTTP 200 with JSON. Retry must resume at the unheard sentence with no silent provider switch. |
| Performance | Report cold start separately. Across 30 warm sentences record median and p95 click-to-audio, gaps and stop latency. Measure actual words per minute and synthesis time divided by output duration. Separate synthesis throughput from speaking speed. Keep the [Ava ceiling](../decisions/0002-ava-speed-ceiling.md) and general server synthesis limits in place. |
| Listening and cost | Shuffle the same passages at matched loudness and delivered speed. Score naturalness, resemblance and ease of comprehension separately at 1× and 2×. Reject critical word errors. Compare usable choices by delay, setup effort and cost per 100,000 characters, counting retries and local energy. Only the listener can accept an Ava match. |

**Rollback.** Restore the previous voice on each trial site. Delete only the trial server record and stop the confirmed Reverb instance of `audiocpp_server.exe` in Task Manager. Remove the temporary profile and verify reading on the original site. Retain the previous extension build, userscript update URLs and training assets. Before release, run both Edge builds, the server and native-host suites and an isolated browser trial.
