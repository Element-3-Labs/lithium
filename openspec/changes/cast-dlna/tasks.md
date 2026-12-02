# Tasks

## 1. Progressive MPEG-TS output
- [ ] 1.1 `PlaybackRequest.progressive` and the FFmpeg `mpegts` pipe output (video copied when allowed, AAC/AC-3 audio, subtitles burned in, `-ss` before input). Verify with unit tests on the arguments in `playback/command.rs`.
- [ ] 1.2 `GET /playback/{session}/stream.ts`: streamed from FFmpeg's stdout, DLNA headers, the session kept alive while read, a second reader restarting the stream. Verify with an integration test in `tests/it/transcode.rs`: the probed stream is H.264 and AAC in MPEG-TS starting at the asked position, and the idle timer doesn't stop a stream being read.

## 2. Discovery
- [ ] 2.1 `cast/dlna.rs`: parsing SSDP responses and `NOTIFY`, and device descriptions (name, UDN, AVTransport and RenderingControl control URLs, `URLBase`), ignoring non-private `LOCATION`s. Verify with unit tests on captured Samsung, LG and Kodi samples.
- [ ] 2.2 The discovery task (`M-SEARCH` at start and every 5 min, the multicast listener, removal after `byebye` or two missed searches, `GetProtocolInfo`), started only when discovery is on. Renderers join `GET /cast/receivers` with negative ids and kind `dlna`. Verify with an integration test against a fake renderer (a UDP responder and an HTTP description) in `tests/it/cast.rs`: listed, then gone after `byebye`. Also verify that nothing is sent with discovery off.

## 3. Play and control
- [ ] 3.1 The SOAP client (envelope, action call, UPnP error parsing, DIDL-Lite metadata with escaping). Verify with unit tests on the built requests and on parsed responses and faults.
- [ ] 3.2 `play` and the poller for DLNA receivers (session for the caster with `DLNA_TV`, `lan` and `progressive`; `SetAVTransportURI` and `Play`; polling; progress every 10 s and on pause or stop; `cast.state` to the caster; end conditions). Verify with an integration test against the fake renderer: the TV gets the right URI and metadata, the caster's progress follows its reported position, and a UPnP error ends the cast with an error state.
- [ ] 3.3 `control` for DLNA receivers (play, pause, volume, seek in place or by restart, audio and subtitles by restart, stop with a final save). Verify with integration tests against the fake renderer, including Robin's `403`.
- [ ] 3.4 Run `pnpm generate:api` and verify `pnpm typecheck`.

## 4. Clients
- [ ] 4.1 Web: the `dlna` kind's icon and label in the picker, and the remote bar for DLNA (track menus restart the stream; a "couldn't play" error state). Verify with unit tests and `pnpm typecheck`, and with the e2e `cast.mjs` still passing.
- [ ] 4.2 Apple TV and other clients: nothing to change beyond the API types. Verify with `pnpm typecheck`.

## 5. Checks
- [ ] 5.1 Full pre-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`). Verify by hand with a real TV, or Kodi as a renderer, from the web UI: play directly and converted, pause, seek, subtitles, stop, and progress saved. Verify that all pass.
