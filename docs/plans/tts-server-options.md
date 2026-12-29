# TTS server setup from Options

29 December 2026 · [Research and reuse decisions](../Research/landscape.yaml) · [Issue plan](tts-zcode-next.md)

**Decision** — extend the existing MV3 reader. Reuse the worker's two synthesis slots, tab cancellation, retry position, sentence highlighting and Web Audio scheduling. The extension has a real Options surface and a privileged origin. The userscript has neither. Its existing optional JSON audioUrl mode and browser voices must continue to work. Never copy extension credentials into page storage.

## Implementation order

1. Add local server records and presets for OpenAI-compatible speech, Piper, existing PCM and custom JSON POST. Support manual voices and optional explicit discovery. Use literal JSON with typed placeholders, no scripts or arbitrary fetch instructions.
2. Keep endpoints and optional keys in extension-origin IndexedDB. Request only the selected HTTPS host on a user gesture. Allow plain HTTP on loopback. Check the exact destination, omit cookies and refuse redirects. Never sync credentials, export them, or expose them through content messages. Use opaque voice handles that cannot collide across servers. Require explicit selection and invalidate stale handles on edits.
3. Connect saved voices to the normal per-site picker. Save and test separately. Use a neutral test phrase. Missing legacy service must not hide other servers. Keep automatic Ava selection and the legacy 2× guard. Decode complete files or signed mono PCM and retain stop, retry and highlighting.
4. Verify with negative controls for endpoint changes, permission denial, malformed replies, cache isolation and cancellation. Run both builds, root scripts, Windows host checks and isolated Edge. Publish only reviewed files on the working branch. Preserve the local site list and user profiles.
5. Continue #35 with measured output and report where listening remains necessary. Keep #19 and #21 tied to comparable real profiles, and #20 to its existing site acceptance criteria. Do not expand site access to grant server access.

Additional contracts after the first Piper run include Phonon with no speed field, a voice ID in a single URL path segment, and a JSON response with inline base64 audio. Keep the exact host fixed. Test the remote formats with loopback fixtures to avoid cloud charges.

## Implementation and acceptance · 1.50

- [Setup guide](../../edge-extension/README.md#add-a-tts-server-in-options). The shared contract in `server-profiles.js` runs in Options and the service worker. The editor writes local records. Content sends a voice handle and text. The worker checks the sender's saved profile and resolves the endpoint. Configured speech uses per-tab playback state and skips the shared prefetch cache. With precache off, neither the next scheduled sentence nor the next paragraph goes to the configured endpoint in advance.
- The local Z Code planner and test specialist supplied design and test proposals. The lead adapted the tests to the actual API and added browser coverage. The first review returned no usable finding. The follow-up predicted that an ID containing a slash would escape a URL path. The existing negative test blocked it before fetch. Validation now also flags that ID before saving.
- Run `node test_server_profiles.js`, `node test_server_slots.js` and `node test_server_playback.js` for request contracts, malformed audio, cancellation during storage reads, lookahead and recovery. Run `node native-host/test-server-options.cjs` with Playwright and Edge for a temporary profile and loopback fixtures. Tests include missing permission, rejected redirects, an unselected handle, same-name voices on two servers, credential isolation, update, cancellation and deletion.
- Set `READER_TEST_PIPER` to a running Piper HTTP origin on `127.0.0.1` for the live branch of the Edge test. Piper 1.9.3 with en_US-lessac-medium passed discovery, preview, save, reading, muted playback start and stop. Other presets have local contract or fixture evidence. No authenticated cloud service was exercised.
- No userscript migration. Its browser speech and optional JSON audio URL path remain separate from the extension's privileged storage and host grants. Check both paths with the root regression suite. Keep #19, #21, #20 and #35 open for the profile comparison, site adapter pilot and listening tests in the [issue plan](tts-zcode-next.md).

## Rollback

Choose the previous voice before deleting a server. Browser and legacy server routes do not require any new record. Revert to the previous extension build with the matching existing helper if necessary. No helper protocol migration is planned.
