## ADDED Requirements

### Requirement: Music qualities and profiles
The ladder SHALL include audio qualities, lowest first: MP3, AAC, MP3 V0, MP3 320, FLAC, FLAC 24-bit. A release naming an audio format and no resolution or video codec SHALL map to an audio quality.

The server SHALL provide the profiles "Music: Lossless" (FLAC, FLAC 24-bit) and "Music: Any" (every audio quality, cutoff FLAC). Music libraries without a profile SHALL use "Music: Any".

#### Scenario: Lossless only
- **WHEN** an album's profile is "Music: Lossless" and the indexers offer an MP3 320 and a FLAC release
- **THEN** only the FLAC release is accepted
