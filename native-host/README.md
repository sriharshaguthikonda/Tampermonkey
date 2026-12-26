# Shared reading on Windows

[Issue #29](https://github.com/sriharshaguthikonda/Tampermonkey/issues/29) covers the extension's shared reader. It coordinates tabs, windows and profiles in one Windows user session. The standalone userscript cannot connect to a native messaging host. Disable other TTS readers on the same pages if they also produce speech.

## Set up once per extension ID

1. Load the extension in Edge or Chrome. Open the popup or Options and expand **Set up the Windows helper**.
2. Click **Copy setup command**. Run it in Windows PowerShell from the repository root as your normal account. It contains the ID for this installation. A second ID adds to that browser's allowlist. Profiles using the same ID share one registration.
3. Choose **Retry**. Check for **Connected across profiles** and refresh previously open chat tabs. Repeat for other IDs or browsers. If prompted to allow native messaging when updating the extension, review that permission before enabling it.

The command builds the helper locally using the .NET Framework compiler on 64-bit Windows. Use .NET Framework 4.8 with Windows PowerShell 5.1. There is no package restore, administrator install, login service, Background-Muter dependency, AI model or mandatory TTS server. The helper starts on demand and exits about 30 seconds after the last client leaves. To update the helper, close readers, wait for it to exit and run setup again.

### Choose how to listen

Use **Shared reading → Playback & notifications**. The shared settings save on their own.

| Playback | When a reply finishes |
| --- | --- |
| Keep reading (default) | Leave the new answer unread while another reader is active. The existing Auto-read setting controls starting when idle. |
| Queue | Read in completion order. Waiting replies take priority over another loop. |
| Switch | At the next sentence break, read the newest reply. Older arrivals stay in the list. Optionally return to the interrupted reading. |
| Independent (per profile) | Use this profile's original controls without the shared helper. Independent profiles can speak over each other. |

The default alert is a short chime at a sentence break. Alternatives are silence, the chat name, the name with a preview or the name with a local summary. Silence still tracks replies. Several completions in a single sentence can share a chime. An immediate full read skips the matching notification. The preview and summary target 20 words, adjustable from 10 to 100.

**Mute notifications** silences alerts across participating profiles until you turn it off. **Use quiet hours** silences alerts on a daily schedule in local time. Both start off. The suggested schedule starts at 22:00 and allows alerts again at 07:00. Muted alerts do not play later. Replies still appear in the list, and queue or switch mode can still start a full reading. Use **Pause** to suspend automatic playback too.

Summary is opt-in. It sends at most 4,000 characters to an already loaded LM Studio language model at `http://127.0.0.1:1234`. If unavailable or slow, the reader uses an excerpt. Spoken notifications use the existing voice settings. Choose a local voice or local speech server if text must remain on the PC.

### Controls and recovery

If server speech fails, the reader stops at the unheard sentence. Choose **Resume** on the interrupted item, or **Pause/Resume** in independent mode. Repeated failures add a short wait before retry, up to 30 seconds. After three failures the tab shows a **TTS!** badge. Successful server playback clears it. If the source text changed, select the sentence again.

Update the Windows helper along with extension 1.39 or later. Older helpers can restart a failed read when an alert finishes. Close the readers, wait for the helper to exit and rerun the setup command above.

- **Play** or **Resume** on an item takes priority. **Focus** brings its source tab forward. **Dismiss** removes the item. Switching windows alone never moves speech between coordinated readers. The old hidden-tab pause policy applies in independent mode.
- **Pause** retains the position. **Stop** pauses automatic starts and returns queued replies to the unread list. Use **Resume** to allow automatic starts again or choose a reply. **Skip** advances past the current reading. Assign optional global reader shortcuts in the browser's extension shortcut settings.
- **Disconnected** means the extension will not start another coordinated stream. Check your ID and browser, then use **Retry**. An administrator policy can also block native messaging. If Windows setup is unavailable, enable independent mode explicitly.
- If the reader vanished before it confirmed silence, first stop any remaining audio. Close an unresponsive source tab if needed. Use **Confirm lost reader is silent** only when it is silent. Recovery leaves playback paused.
- Reopen a matching chat in the same profile to reattach an offline reply. A changed reply or missing history can prevent reattachment. Manual selections and manual navigation depend on the original document. A manually interrupted selection restarts from its beginning. The reader uses word positions when available, estimated for timed server highlights, otherwise a sentence or chunk boundary. Long sentences can split at the engine's length limit.

## Operation and privacy

The registration is under each selected browser's current-user `NativeMessagingHosts\com.chatgptttsreader.coordinator` key. Executable and manifests live under `%LOCALAPPDATA%\TTSReader\Native`. The installer checks the existing registration and binary receipt before replacement. Uninstall per browser from the repository root.

```powershell
.\native-host\install.ps1 -Browser Edge -Uninstall
.\native-host\install.ps1 -Browser Chrome -Uninstall
```

The last uninstall removes the matching executable and leaves local reading state intact. To reset that state, first close all readers and wait for the helper to exit. Move the applicable `%LOCALAPPDATA%\TTSReader\session-<session ID>.json` aside.

The helper stores settings, profile and document IDs, tab numbers, opaque reply hashes, playback offsets, the last grant and up to 100 entries and 512 recent IDs. At capacity it retires old unread items first. Chat titles are transient labels in participating extension panels. Reply bodies remain in their source tabs except when passed to the selected speech or summary service. The helper does not log chat text. Reopening a different Windows session can give a different reading list.

For a handoff problem, open **Playback & notifications → Playback diagnostics** in each affected profile soon after it happens. **Download events** saves up to 100 recent events from that profile as JSON. Each row contains a timestamp, event type, playback type, backend and temporary labels for the profile, tab and reading. This export excludes chat titles, text, URLs and raw identifiers. **Clear events** or a service worker restart clears the in-memory log and resets its labels. Any files already downloaded remain on disk.

### Protocol and checks

Each profile opens a native stdio bridge. Protocol v1 uses a four-byte little-endian length and UTF-8 JSON, limited to 512 KiB. A user and session scoped mutex selects a broker. Local named pipes have a user ACL, a network deny rule and session checks. Same-user local processes are within the trust boundary.

A profile registers its document addresses. The broker commits a unique token before granting either speech or a notification. A manual start requests immediate cancellation. An automatic switch waits for a boundary. The old document confirms browser speech is no longer speaking or pending and its Web Audio contexts are closed. Only the matching profile, document, tab and token can release a grant. A disconnect, restart or missed heartbeat blocks reassignment until confirmed. A timeout alone never grants playback.

The reader also fences itself if the broker stops acknowledging heartbeats. After losing a grant in transit, only the original live document can confirm that it never started. The broker can then retry with a fresh token. A new document cannot clear another reader's block. The last 256 control request IDs suppress repeated commands. Repeated manual starts in a tab update its manual bookmark without replacing unread replies.

Run from the repository root on Windows.

```powershell
.\native-host\install.ps1 -BuildOnly
node test_coordinated_speech.js
node native-host/test.cjs
# Optional Edge checks require Playwright and a local English voice.
$env:TTS_NATIVE_VOICE_TEST = '1'
$env:TTS_WORKER_TEST = '1'
node native-host/test-edge.cjs
```

The Edge test uses temporary unpacked extensions, profiles, test-only host registrations and a synthetic ChatGPT page. It removes those registrations on exit. Set `PLAYWRIGHT_PATH` to an existing Playwright package directory if necessary. Omit the voice flag to use a simulated speech device plus real Web Audio. A silent test can verify start, cancellation and completion events. Audible overlap, actual live replies, configured local inference, and coexistence on a separate Windows installation still require listening or deployment checks.

The worker test terminates only the test extension's service worker during playback. Set `TTS_WORKER_TEST` to `only` for this check alone. To include a Chrome cross-browser handoff, set `TTS_CHROME_PATH` to a Chrome for Testing executable that supports unpacked extensions.

### Measure speech speed and speech events

```powershell
$env:PLAYWRIGHT_PATH = '<existing playwright package directory>'
node native-host/bench-ava.cjs            # rate sweep, commas, queued sentences; writes docs/Research/tts-speed-ava/ava-bench-<stamp>.json
node native-host/diag-speech-events.cjs   # one short utterance in eight launch variants; shows start, word and end counts
```

The benchmark keeps the machine silent. The diagnostic drops that safeguard in two of its eight variants, so run it where a brief sound is acceptable. Online natural voices appear only with the launch recipe built into the two scripts. The results are in [docs/Research/tts-speed-ava/](../docs/Research/tts-speed-ava/README.md) and the decision they support is [0002 — Ava speed ceiling](../docs/decisions/0002-ava-speed-ceiling.md).
