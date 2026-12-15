## Why
Plexamp's sonic analysis finds songs and artists that sound alike, makes radios by sound and walks a "path" from one song to another. Lithium only knows genres, tags and listening history, so a radio from a song can't follow how it sounds.

## What Changes
- A background job, "Listening to songs", listens to each song once:
  - the song's newest file, newest songs first;
  - up to three 10-second excerpts (one from the middle for songs under 40 s), each turned into a vector by an audio model, then averaged;
  - stored as 960 signed bytes in `track_sounds`, keyed by song, file and model, so a replaced file or a new model is listened to again;
  - it pauses during playback, like the other jobs, and starts after each scan.
- The model is EfficientAT `mn10_as` (MIT licence, about 20 MB), exported to ONNX with its mel front end inside. It runs on the CPU in pure Rust (`tract-onnx`), so the server needs no new system library.
  - It is downloaded once, on first use, into the data folder's `models/` and checked against its SHA-256.
  - It is published as an asset of the Lithium GitHub release `sonic-model-v1`.
  - `LITHIUM_SONIC_MODEL` names a local file instead (offline servers); `LITHIUM_SONIC_MODEL_URL` another place to download it from.
- `GET /api/v1/items/{id}/sounds-like` (a song, an album or an artist): the nearest songs (its own left out) and the artists whose songs sound closest, both limited to what the person can see. `analyzed: false` until its songs are listened to.
- A radio by sound: `RadioSource.sound` (a song, an album or an artist), and `MixRules.sound` (up to 20) for mixes. Songs come from the nearest, shuffled, drifting with what just played. Before the songs are listened to, it plays as a radio from that seed.
- `POST /api/v1/sonic/path` (`from`, `to`, `steps` 3–50, default 12): songs that go step by step from one song's sound to the other's. `409` while either song isn't listened to yet.
- Web and Apple TV:
  - a song's, album's or artist's menu: "Radio by sound";
  - a song's menu: "Path here from the song playing", which queues the path after the song playing;
  - artist and album pages: "Sounds like this", the nearest songs and "Artists that sound alike".

## Impact
- Server:
  - `src/sonic.rs` (new): the job, the model, the in-memory index;
  - `api/sonic.rs` (new): sounds-like and path;
  - migration `0103_sonic.sql`;
  - `radio/mix.rs` (`sound`), `api/radio.rs` (`RadioSource.sound`);
  - `ProviderUrls.sonic_model`;
  - dependency `tract-onnx`.
- Core: `sonic.ts` (`pathStart`, `SOUND_KINDS`).
- Web: `lib/sonic.ts`, `components/title/SoundsLike.tsx`, `TrackList` (a line under the title), the item menu and the title page.
- Apple TV: the same, in its `lib/sonic.ts`, `components/title/SoundsLike.tsx`, item menu and title page.
- Not covered:
  - The GPU: the CPU is fast enough for about a second per song.
  - Picking the start of a path other than the song playing.
