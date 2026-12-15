## ADDED Requirements

### Requirement: Translated subtitles
`POST /api/v1/playback/{session}/subtitles/{name}/translate` SHALL translate a text subtitle track of the person's own session into a language, with their assistant model, cue by cue, keeping every cue's timing, and store it like a downloaded subtitle. The players SHALL offer "Translate to {language}…" when no track is in the person's subtitle language and the assistant is available.

#### Scenario: Timings kept
- **WHEN** a track of 3 cues is translated
- **THEN** the new track has 3 cues with the same timings and the translated words
