## Context
Wanted is built around a movie and show choice, and many branches fall back to "show" for anything that isn't a movie. Music libraries already exist, built from tags as Artist → Album → Track, and albums are matched to MusicBrainz release groups.

## Decisions
- **The album is the unit.**
  - One wanted album targets the whole release group. Single tracks and discographies are out of scope.
  - The provider is `musicbrainz` and the provider id is the release-group MBID.
  - The artist name is stored on the entry (`wanted.artist`), because searches and release matching need it.
- **Audio qualities are on the same ladder,** after the video ones, so ranks compare as before:
  - `mp3` < `aac` < `mp3-v0` < `mp3-320` < `flac` < `flac-24`.
  - A release maps to an audio quality when it names an audio format (FLAC, MP3, AAC, Opus) and no resolution or video codec.
  - Release names in music use "WEB" as a source, so the audio check wins over the source.
- **Status of an album:**
  - it is available when a library album item has `$.musicbrainz` equal to the MBID;
  - its quality comes from track extensions: lossless gives `flac`;
  - lossy gives `unknown`, which counts as available, like video files whose name tells no quality.
  - `shortcut:` read the bitrate from the probe to allow upgrades from lossy files.
- **Matching releases:** the normalized release title must start with the artist and contain the album title. The year is not required.
- **Import:**
  - every audio file is imported, plus cover images (`cover`, `folder`, `front` .jpg/.png);
  - the destination is the album's existing folder, else `<library folder>/<Artist>/<Album> (<Year>)/`;
  - files from sub-folders (CD1, CD2) land in the album folder, and `free_name` avoids clashes;
  - albums have no renaming template (`shortcut:`);
  - albums are never replaced on upgrade (`shortcut:`), since lossy tracks don't tell their quality;
  - subtitles are never fetched for albums.
- **Size limits:** the music profiles have no MB-per-hour limits, so the runtime-based size check does not apply.

## Risks
- Scene MP3 releases often name no format ("Artist-Album-WEB-2014-GRP"). They parse as a video WEB-DL, which no music profile allows, so they are skipped. The mitigation is preferring trackers that tag formats.
