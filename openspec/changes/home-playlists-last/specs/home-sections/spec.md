## MODIFIED Requirements

### Requirement: Playlist rows
A person SHALL be able to show any of their playlists (own or shared with them) as a row on Home, from the playlist's menu or Home settings. Each row SHALL hold the playlist's first titles they may see, in its order (a smart playlist's from its rules), and SHALL link to the playlist with "Show all". Empty playlists SHALL show no row. `GET /home` SHALL return these rows in a `playlists` section. These rows SHALL come last on Home, below the libraries' rows and Rediscover.

#### Scenario: Shown on Home
- **WHEN** someone chooses "Show on Home" for a playlist and opens Home
- **THEN** Home has a row with that playlist's name and its first titles

#### Scenario: Below everything else
- **WHEN** a person has a playlist on Home
- **THEN** its row is the last row of Home
