## MODIFIED Requirements

### Requirement: File length in item responses
Item responses SHALL include, from the item's newest file as probed:
- `length`: its length in seconds;
- `audio_codec`: the codec of its first audio stream (`mp3`, `flac`, `aac`…);
- `bitrate`: its overall bitrate in bits per second.

Each SHALL be `null` when the item has no file, the file isn't probed yet, or the probe doesn't have it.

#### Scenario: Track list
- **WHEN** a client lists an album's children
- **THEN** each track carries its file's length, audio codec and bitrate, without a request per track

#### Scenario: Unknown bitrate
- **WHEN** a track's probe has no bitrate
- **THEN** its `bitrate` is `null`
