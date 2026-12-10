## ADDED Requirements

### Requirement: Equalizer on Apple TV
The Apple TV app SHALL play songs with the person's equalizer: it SHALL read their equalizer from their account, choose a song's curve from its genres (and its album's and artist's) as the web does, and send that curve with the song's playback request, so the server applies it while converting. With the equalizer off or flat, songs SHALL play as before. A change to the equalizer while a song plays SHALL restart the song with the new curve where it was. The full player's "About this song" SHALL say which preset plays and why ("Rock, for all music", "Bass boost, from your style “Hip hop”", "Rock, the genre preset"), or "Off". The Playback settings SHALL NOT say the equalizer is unavailable on Apple TV.

#### Scenario: A song with a style's preset
- **WHEN** the person's equalizer is on with Rock for all music and a style "Hip hop → Bass boost", and a "Hip-Hop" song plays on Apple TV
- **THEN** the song's playback request carries the Bass boost curve, and "About this song" says "Bass boost, from your style “Hip hop”"

#### Scenario: The equalizer off
- **WHEN** the equalizer is off and a FLAC song plays on Apple TV
- **THEN** the request carries no curve, the song plays as its original file, and "About this song" says "Off"
