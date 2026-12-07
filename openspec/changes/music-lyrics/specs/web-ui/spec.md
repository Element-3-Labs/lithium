## ADDED Requirements

### Requirement: Lyrics in the full player
When the playing song has lyrics, the full-screen player SHALL offer a Lyrics panel. Synced lyrics SHALL mark the line being sung and keep it in view, and choosing a line SHALL play from its time; plain lyrics SHALL show as text. Without lyrics, no Lyrics button SHALL show.

#### Scenario: Tapping a line
- **WHEN** someone taps a synced line in the Lyrics panel
- **THEN** the song plays from that line and the line is marked as current
