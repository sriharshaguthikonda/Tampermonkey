# ChatGPT TTS Reader Extension

An Edge extension that converts ChatGPT conversations into speech with highlighting and navigation controls. This is a port of the Tampermonkey script to a full-fledged Edge extension.

## Add a TTS server in Options

1. Open **Options → TTS servers → Add a server**. Choose a preset and give the server a recognizable name.
2. Paste the speech URL. A preset also accepts the server origin and fills in its usual path. For a reverse proxy with a path prefix, enter the complete URL and adjust the voice list path.
3. Choose authentication if needed. Check the destination before granting access. **Load voices** replaces the list with the server's IDs. If discovery is unavailable, enter one voice ID per line.
4. **Test voice** plays a fixed sample with the first ID without saving. **Save server** stores the connection. Cloud providers may charge for tests and reading.
5. Pick the site profile you want. Under **Voice & audio → Voice**, choose the server and voice, then save the site settings. Repeat for other profiles as needed. Check automatic reading and **Server precache** before sending page text. Turn precache off to send each sentence only when it is needed.

| Preset | Expected speech endpoint | Setup tip |
| --- | --- | --- |
| OpenAI compatible, Kokoro FastAPI | `/v1/audio/speech` | Set the deployed model and voice. Some servers have no voice list. Change `response_format` if WAV is unavailable. |
| Piper HTTP | `/synthesize` | Use the server origin, for example `http://127.0.0.1:5000`, and load installed voices from `/voices`. |
| Phonon | `/v1/audio/speech` | Uses a fixed rate and omits the speed field. |
| ElevenLabs | `/v1/text-to-speech/$voice` | Enter the provider's voice ID and use the xi-api-key header. |
| Google Cloud TTS | `/v1/text:synthesize` | Supply a current bearer token. The example uses US English. Match the language code to your voice. Tokens are not renewed automatically. |
| Reader PCM | `/v1/tts` | For additional servers speaking the original mono PCM protocol. Existing loopback voices still work without setup. |
| Custom JSON POST | Full speech URL | Match the JSON keys and response format to the server's documentation. |

Use **Advanced request and audio settings** below the save button to adjust a preset. For example, a custom endpoint could accept this body.

```json
{
  "message": "$text",
  "speaker": "$voice",
  "options": { "rate": "$speed" }
}
```

Use placeholders as complete quoted values. `$text` is required. `$voice` and `$model` insert strings. `$speed` and its reciprocal `$lengthScale` insert numbers. The reader requests between 0.5× and 2× when a rate field is present. Only `$voice` can also occupy a whole URL path segment. Use a complete browser-decodable file such as WAV or MP3, signed 16-bit little-endian mono PCM at 8–96 kHz, or JSON with a file encoded as base64 under `audioContent` or `audio`. Streaming sockets, audio download links, multipart requests and provider-specific signing need an HTTP adapter.

**Privacy and troubleshooting.** The extension uses HTTPS or local HTTP on `127.0.0.1` or `localhost`. It asks for optional HTTPS access by hostname. Speech goes to the saved endpoint only. Redirects, credentials in URLs and query strings are rejected. Keep secrets in the key field. Servers and keys are stored unencrypted in this browser profile's extension database and excluded from settings exports. The site preference can sync an opaque voice ID. Another browser without that record shows an unavailable voice. Editing or deleting a server invalidates its old selections. Select a new voice in each affected site profile. To revoke a browser host permission, use the extension's site access controls.

If a test times out, warm up the model and retry. The limit is 12 seconds and 12 MiB per speech response. If a test works but reading fails, check that the intended site profile has the saved voice. [Design and verification](../docs/plans/tts-server-options.md)

## Features

- **Text-to-Speech**: Converts ChatGPT responses to natural-sounding speech
- **Word Highlighting**: Visually tracks the currently spoken word
- **Improved Highlighting Reliability**: Fixed DOM exceptions that could occur during per-word highlighting
- **Diagnostic Logging**: Adds an early content diagnostics module so ChatGPT load failures can be inspected from DevTools
- **Emoji Skipping**: Emojis are marked with `aria-hidden` so they're not spoken
- **Navigation Controls**: Navigate sentence by sentence
- **Customizable Speed**: Adjust the speech rate to your preference
- **Keyboard Shortcuts**: Control playback with keyboard shortcuts
- **Responsive UI**: Clean and intuitive interface
- **Crosshair Start**: Press the activation key and click anywhere to begin
  reading from that paragraph
- **Pointer Arrow**: An arrow guides you to off-screen text when reading

## Installation

Version 1.38 coordinates speech across profiles in the same Windows sign-in session,
and the shared reading settings save on their own. When another chat finishes, you
hear **one short chime at a sentence break**. Your reading continues and the reply
stays in the shared list. Change this in **Shared reading → Playback & notifications**.

While a reply is being generated the reader speaks each completed sentence, including
the third and later replies in one tab. With a browser voice, if speech ends without
starting, reading stops with a notice: unmute the tab and play again.

Explicitly selected local Microsoft David (US) and Microsoft James (Australia) can be
set up to 3x. Online natural voices such as Ava speak at most 2x, which is Microsoft's
limit; see [the Ava speed decision](../docs/decisions/0002-ava-speed-ceiling.md).

### Prerequisites
- Microsoft Edge browser (version 88 or later)
- Node.js and npm (for building the extension)

### Steps

1. **Clone or download** this repository
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Generate icons** (if needed):
   ```bash
   node generate-icons.js
   ```
4. **Load the extension in Edge**:
   - Open Edge and go to `edge://extensions/`
   - Enable "Developer mode" (toggle in the bottom left)
   - Click "Load unpacked" and select the `edge-extension` directory
5. Open the extension and expand **Set up the Windows helper**. Copy the command
   into PowerShell in the repository root. Choose **Retry** and reload your chat tabs.
   Repeat for each different extension ID. See [setup and troubleshooting](../native-host/README.md).
   Without the helper, explicitly choose **Independent mode** to use this profile
   alone. Other profiles can speak at the same time in this mode.

## Dev vs Production builds

From the repo root, run:

```bash
node build.js
```

This creates `dist/dev` and `dist/prod`. Load either folder from `edge://extensions/` with **Load unpacked**. The dev build shows `ChatGPT TTS Reader (DEV)` and defaults verbose diagnostics on through the dev channel. The production build keeps the normal extension name and stays silent by default; enable the **Debug logging** checkbox in options when troubleshooting.

After rebuilding, click **Reload** on the extensions page for the loaded unpacked extension. The source `edge-extension/` folder remains loadable and behaves like production defaults without a channel badge.

## Usage

1. Navigate to [ChatGPT](https://chatgpt.com/) or [ChatGPT legacy](https://chat.openai.com/)
2. Click the extension icon in the toolbar
3. Use the controls to start/stop reading
4. Use the navigation buttons to move between sentences
5. Adjust the speech rate using the slider

### Keyboard Shortcuts

- **Shift + U**: Activate crosshair to choose where reading starts
- **Ctrl + Shift + P**: Pause/Resume reading
- **Escape**: Stop reading
- **Left/Right Arrows**: Navigate between segments
- **Ctrl + Left/Right Arrows**: Jump multiple segments (configurable)
- **Home/End**: Jump to first/last segment (preview)
- **Ctrl + Home/End**: Jump to first/last and resume reading
- **Space**: Pause/Resume while a TTS session is active
- **[ / ]**: Decrease/increase speech rate by configured step
- **R**: Replay current segment
- **L**: Toggle loop to top
- **A**: Toggle auto-scroll

## Troubleshooting and diagnostics

The branch includes an early diagnostics module at:

```text
edge-extension/modules/05-diagnostics.js
```

It loads immediately after `00-namespace.js`, before the rest of the content modules. Open DevTools on the ChatGPT tab and filter the Console for:

```text
[ChatGPT TTS Reader]
```

Debug logs are off by default. Enable **Debug logging (console + diagnostics capture)** in the extension settings or popup to collect verbose console output and diagnostics capture. Warnings and errors are still printed and captured when debug logging is off.

Useful checks from the ChatGPT page console:

```js
window.__TTSDiag.getDiagnostics()
```

```js
window.__TTSDiag.disable()
```

```js
window.__TTSDiag.enable()
```

`window.__TTSDiag.enable()` sets the `chatgptTtsDebug` localStorage override to `true`; `window.__TTSDiag.disable()` sets it to `false`. Those overrides take priority over the checkbox.

The diagnostics module also responds to this extension message action from popup/background tooling:

```text
getDiagnostics
```

Use **Export diagnostics JSON** in settings or the popup to download the latest captured diagnostics buffer, including errors, CSP violations, and long tasks captured while debug logging is enabled.

To force logs off manually:

```js
localStorage.setItem('chatgptTtsDebug', 'false');
```

To force logs on:

```js
localStorage.setItem('chatgptTtsDebug', 'true');
```

## Local Reverb speech

In PowerShell 7, run the following from the repository root. The launcher verifies the pinned Windows CPU runtime and model and starts a loopback server on port 17864. It leaves an occupied port alone. No API key or automatic startup is involved.

```powershell
pwsh -File .\native-host\start-reverb.ps1 -Install
```

Omit `-Install` on subsequent starts. Add `-ChatGPTOrigins` if using the userscript. This allows requests from `https://chatgpt.com` and `https://chat.openai.com`. A browser may also ask you to allow local network access.

In **Options → TTS servers**, select **Reverb (local)**, test and save it. Choose its voice under **Voice & audio** for the desired site. Set 2.3× or higher for 2.25× pitch-preserving playback. The browser estimates word highlights using the audio clock. Synthesis runs at normal speech speed. CPU generation can leave gaps between sentences. Spell out important numbers and symbols to reduce pronunciation errors. See [the local tests](../docs/plans/tts-reverb.md).

**Reverb startup and memory** shows a command for the next manual launch. The default is 16 CPU threads. The first speech request loads the model. After 10 idle minutes the model unloads and the server stays available. Choose a shorter delay to free RAM sooner or **Keep loaded** to skip idle unloading. **Check model on port 17864** reads the local model status without sending text. Changing a startup choice does not reconfigure a running server.

To stop the server, use Windows Task Manager to end `audiocpp_server.exe` after confirming its PID matches the launcher output. The model weights are CC BY-NC 4.0. Check the separate [Higgs codec terms](https://huggingface.co/bosonai/higgs-audio-v2-tokenizer) before use.

## Building for Distribution

To create a package for the Edge Add-ons store:

1. Run the build script:
   ```bash
   npm run build
   ```
2. This will create a `dist` directory with the production-ready extension
3. Zip the contents of the `dist` directory
4. Submit to the Microsoft Edge Add-ons store

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- Built with the Web Speech API
- Inspired by various TTS browser extensions
