## ADDED Requirements

### Requirement: Songs playing show their album's cover
The activity's "Now playing" SHALL give a song its album's cover, as it gives an episode its show's poster.

#### Scenario: A song plays
- **WHEN** someone plays a track of an album that has a cover
- **THEN** the overview's "Now playing" shows that cover beside the song

### Requirement: Songs playing show as songs
In the overview's "Now playing", a song SHALL show a square cover and, under its title, its artist and album.

#### Scenario: A song plays
- **WHEN** someone plays "Sunburn" from Muse's "Showbiz"
- **THEN** "Now playing" shows the square Showbiz cover, "Sunburn", and "Muse · Showbiz", each name linking to its page
