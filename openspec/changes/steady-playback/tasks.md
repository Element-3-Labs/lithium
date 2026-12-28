# Tasks

## 1. Server

- [x] 1.1 Finished sessions kept across a restart. Verify: `cargo nextest run -E 'test(a_finished_stream_plays_on_after_the_server_restarts)'`
- [x] 1.2 Updates wait for people watching, `now`, the Lithium Server app told only then. Verify: `cargo nextest run -E 'test(/^server_update::/)'`
- [x] 1.3 First cues, timing without the text, the next episode's track. Verify: `cargo nextest run -E 'test(/^transcode::.*subtitles/)'`
- [x] 1.4 Waits on lost streams and agents' requests in the log. Verify: `cargo nextest run -E 'test(/^(transcode|agents)::/)'`
- [x] 1.5 A share that goes away is waited for; a conversion cut short never ends the film. Verify: `LITHIUM_SMB_TESTS=1 cargo nextest run -E 'test(a_file_being_read_survives) | test(a_conversion_cut_short)'`

## 2. Players

- [x] 2.1 `ReadAhead.swift` (both copies): checked and restarted, lost streams, finished streams
- [x] 2.2 Apple TV: coming back, growing waits, without the cache, lost streams, skips, early subtitles
- [x] 2.3 Web, desktop and iPhone: the same, and closed players let go
- [x] 2.4 Android TV: a lost stream is opened again
- [x] 2.6 Apple TV and iPhone: files the system deleted are loaded again; Apple TV: a stuck player is opened again in 3 s
- [x] 2.9 Apple TV: a picture that freezes without a word is a wait; a skip under way keeps its target
- [x] 2.10 Apple TV and iPhone: a stream opened before its conversion was finished plays to its end
- [x] 2.5 About: who the update waits for, "Update now"
- [x] 2.7 Web and desktop: a slow start begins where asked
- [x] 2.8 Every app: a 0.5 Mb/s quality; stereo sound at low caps; web and desktop: the player goes straight to what the measured speed carries

## 3. Walk it (e2e)

- [x] 3.1 `server-update.mjs`: a film plays on through an update that waited for it
- [x] 3.2 `subtitles-ahead.mjs` (new)
- [x] 3.3 `appletv-steady.mjs` (new): a lost stream, a skip in place, a pause, leaving the app and coming back, the cache's files deleted, the cache silent mid-film
- [x] 3.4 `playback-direct.mjs`: a very slow connection plays from where it was asked, without a jump, at a quality it carries; `iphone-video-read-ahead.mjs`: skips stay in the stream once converted; the player scripts still pass

## 4. Website and checks

- [x] 4.1 Website: streaming and server pages, catalog
- [x] 4.2 Pre-commit checks, every platform's build
