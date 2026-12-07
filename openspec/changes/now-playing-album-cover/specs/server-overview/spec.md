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

### Requirement: Each play shows once
"Now playing" SHALL list a person's item once, from their latest play of it, even when more than one recent play of it was recorded.

#### Scenario: Two recent plays of one song
- **WHEN** a song has two plays updated in the last minute for the same person (an offline report, a second device)
- **THEN** "Now playing" shows it once, at the latest play's position
