# Tasks

## 1. Server
- [ ] 1.1 Extract `stream_items::start(state, user, item, request)` from `play`; `/items/{id}/playback` honours `lan` (tests: a stream session with LAN URLs)
- [ ] 1.2 `Media { File, Stream }` in cast grants; `cast::play` accepts a streaming title with a release (400 without one); `grant_playback` starts the stream as the caster (test with a stub indexer)
- [ ] 1.3 DLNA casts of streams: `load` with `Media::Stream`, MIME from the source name, seeks reuse the release (test with the renderer stub)
- [ ] 1.4 `poster.jpg` of a streamed session serves its title's poster (test)

## 2. Web
- [ ] 2.1 `useStreamStep` hook shared by MediaPlayer and CastButton; the receiver's MediaPlayer shows steps for a cast stream
- [ ] 2.2 `deviceSession` item form; CastButton enables devices for available streams and shows the step on the target's row
- [ ] 2.3 Title page shows "Play on…" again for streaming titles with a release

## 3. Checks
- [ ] 3.1 Full checks; the cast e2e (Lithium receiver, DLNA stub) extended with a stream; manual check on the Bose speaker (DLNA) and a Chromecast
