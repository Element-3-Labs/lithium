## MODIFIED Requirements

### Requirement: Subtitles
The playback response SHALL list subtitle tracks with language, title, whether they are forced, and whether they are text or image. Text tracks SHALL be served as WebVTT at `/api/v1/playback/{session}/subtitles/{index}.vtt`, timed for the session's start. An embedded text track of a library file SHALL be extracted from the file at most once while the file is unchanged, kept on the server, and re-timed for each session. Requests for the same track SHALL share one extraction, which SHALL finish even when the request that started it gives up. Choosing an image track (PGS, VobSub, DVB) SHALL burn it into the video (transcode). Clients SHALL default to a forced track in the audio's language when there is one.

#### Scenario: SRT subtitles
- **WHEN** a client asks for an SRT track's WebVTT on a session started at 600 s
- **THEN** it receives WebVTT whose cues are shifted so they match the session's timeline

#### Scenario: Seeking with subtitles on
- **WHEN** a person seeks five times in a film with embedded subtitles shown
- **THEN** the server reads the film for the subtitles once, and each new session gets them re-timed without reading it again
