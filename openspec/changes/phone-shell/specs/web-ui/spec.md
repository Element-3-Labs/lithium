## ADDED Requirements

### Requirement: Phone navigation
Below 768 px wide, outside TV mode, the web UI SHALL navigate with a bottom tab bar of Home, Search, Music, Video and You, each with a visible label, the current one marked. Pages outside the tabs SHALL stay under the tab they were opened from. The player bars SHALL sit above the tab bar, and fixed bars SHALL keep clear of the device's safe areas. Wider windows SHALL keep their existing navigation.

#### Scenario: Opening Music on a phone
- **WHEN** someone taps Music in the tab bar
- **THEN** the Music page lists their music libraries and playlists, and Music is marked current

#### Scenario: An album from the Music tab
- **WHEN** they open a music library, then an album
- **THEN** Music stays marked current and the album page shows Back

#### Scenario: Music playing
- **WHEN** a song plays
- **THEN** the player bar sits above the tab bar, covering none of it

#### Scenario: Desktop window
- **WHEN** the window is 1024 px wide
- **THEN** the sidebar shows and the tab bar doesn't
