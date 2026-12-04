# Design

## Decisions
- **The request carries the choice:** `OfflineRequest` gains `audio_languages`, `subtitles` (`none` | `forced` | `chosen`) and `subtitle_languages`. Without them, older clients behave as before (one audio track, no subtitles).
- **Choosing streams per file:**
  - audio: the first track of each wanted language, in the order given (the first is the default), else the default track;
  - text subtitles: the wanted languages (forced only: forced tracks);
  - image subtitles: the first one chosen is burned (`PlaybackRequest.subtitle_stream`, as for streaming).
- **The copy:** `decide` plans the first audio track and the picture. Extra tracks get `offline_audio`: copied when they fit, else AAC (640 kb/s 5.1, 256 kb/s stereo). `mp4_args` maps them with stream-specific options (`-c:a:N`), and the first is marked default. The copy key and the leaf `version` include the audio choice, so another choice is another copy.
- **The original as it is:** the playback decision is Direct, every audio track is chosen, and nothing is burned.
- **Subtitles:** each kept text track is extracted once into the server's subtitle cache, the same one streaming uses (`subtitles-cache`), and linked with the same signed download links. While a track is extracted, its leaf stays `preparing`, so the device asks again.
- **The choices endpoint:** `POST /offline/items/{id}/choices` (with `keep` and `capabilities`) lists the audio languages (with bytes, converted or not), the subtitle languages (forced, image) and the video bytes across the title's files, so the dialog can show a size. Bytes are estimates from codec rates.
- **On the device:**
  - Each root keeps its `choices`.
  - Subtitle files sit next to the video in the store (`<file>.s<n>.vtt`) and are part of the leaf's readiness.
  - The local session lists the kept audio tracks (switched with the element's `audioTracks` where the web view has it) and the subtitle files.

## Risks / Trade-offs
- **Extraction time:** pulling embedded text subtitles out reads the whole file once, cached. It delays the download of an original file with subtitles.
- **Switching audio offline:** Android's web view has no `audioTracks`, so the first chosen language plays there.
