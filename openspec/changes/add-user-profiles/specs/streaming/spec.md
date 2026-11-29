## ADDED Requirements

### Requirement: Preferred audio language
When a playback request names no audio track, the server SHALL pick:
1. the first audio track in the user's `audio_language`, where the ISO 639-2 bibliographic and terminology codes count as the same language (for example `fre` and `fra`);
2. otherwise the default track;
3. otherwise the first track.

A track named in the request SHALL always win.

#### Scenario: French audio preferred
- **WHEN** a user preferring `fre` plays a file whose default track is English and which has a `fra` track
- **THEN** the session plays the `fra` track
