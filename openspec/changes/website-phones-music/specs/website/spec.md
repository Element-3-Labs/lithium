## ADDED Requirements

### Requirement: Phone, music and reverse proxy coverage
The website SHALL describe using Lithium on a phone, automatic backups, and the music player (full screen, lyrics, sleep timer). The docs SHALL include a music guide that says how to add lyrics files, a phone guide, and instructions for running the server behind a reverse proxy, including the WebSocket, upload and scheme settings it needs and how to diagnose a 502. The website SHALL NOT claim that apps connect through remote access before they do.

#### Scenario: Someone adds lyrics
- **WHEN** a reader opens the docs' music guide
- **THEN** it says where to put a `.lrc` file, shows the format, and says that the app shows the lyrics without a rescan

#### Scenario: A proxy returns 502
- **WHEN** a reader's proxy answers 502 Bad Gateway
- **THEN** the Networking docs tell them to test from the proxy's machine, and what each result means
