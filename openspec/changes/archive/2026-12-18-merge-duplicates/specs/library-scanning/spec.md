## MODIFIED Requirements

### Requirement: TV shows
In a shows library, each video file with an episode marker (`S01E02`, `s1e2`, `1x02`) SHALL become an episode, under its season, under its show. Inside a season folder, a file name that starts with an episode number (`02 - Title`, `E02`, `Episode 2`) SHALL also be an episode of that folder's season. A season folder is `Season N`, `SNN`, `Specials`, or a season word in another language (`Saison`, `Staffel`, `Temporada`, `Stagione`, `Seizoen`, `Sezon`, `Säsong`, `Sæson`, `Sesong`, `Kausi`) followed by a number, alone or after other words ("Le laboratoire de Dexter Saison3"); its season is the number at its end.

The show title SHALL come from the show folder when the file is in a season folder: the folder above it. Otherwise it SHALL come from the folder the file is in when the text before the marker is empty or names that folder (with or without a year), and from the text before the marker in any other case.

A `Specials` folder or an `S00` marker SHALL map to season 0. For multi-episode files (`S01E01E02`), the first episode number SHALL be used. Other video files SHALL be skipped and counted as unrecognized.

#### Scenario: Episode in a season folder
- **WHEN** `Breaking Bad/Season 1/Breaking Bad - S01E03 - ...And the Bag's in the River.mkv` is scanned
- **THEN** show "Breaking Bad", season 1 and episode 3 are indexed

#### Scenario: Marker without a title
- **WHEN** `The Office (US)/Season 2/S02E01.mkv` is scanned
- **THEN** the episode is indexed under show "The Office (US)", season 2

#### Scenario: Number only, in a season folder
- **WHEN** `Breaking Bad/season 01/02 - Cat's in the Bag.mkv` is scanned
- **THEN** show "Breaking Bad", season 1 and episode 2 are indexed

#### Scenario: Number only, outside a season folder
- **WHEN** `Loose/02 - Title.mkv` is scanned
- **THEN** it is skipped as unrecognized

#### Scenario: Files of one show named two ways
- **WHEN** `Bluey/Season 1/Bluey.S01.E01.mp4` and `Bluey/Season 3/Bluey.2018.S03E01.mkv` are scanned
- **THEN** both are episodes of one show "Bluey"

#### Scenario: A season folder named after the show
- **WHEN** `Dexter/Dexter Saison1/1x01 - Pilote.avi` and `Dexter/Dexter Saison3/3x01 - Nickel Chrome.avi` are scanned
- **THEN** both are episodes of one show "Dexter", in seasons 1 and 3

#### Scenario: Several shows in one folder
- **WHEN** `Misc/Fargo.S01E01.mkv` is scanned
- **THEN** it is an episode of "Fargo"

### Requirement: Music
In a music library each audio file SHALL become a track under its album under its artist. Artist (album artist preferred), album, track title, track number and year SHALL come from the file's tags when present, falling back to the folder structure `Artist/Album/NN - Title`.

Two artist names SHALL be the same artist when they differ only by case, punctuation, accents, a leading "The", or a featured artist after "feat.", "ft." or "featuring".

#### Scenario: Tagged file
- **WHEN** a FLAC file tagged album artist "Daft Punk", album "Discovery", track 1 "One More Time" is scanned
- **THEN** artist "Daft Punk", album "Discovery" and track 1 "One More Time" are indexed

#### Scenario: Untagged file
- **WHEN** an untagged file `Air/Moon Safari/02 - Sexy Boy.mp3` is scanned
- **THEN** artist "Air", album "Moon Safari" and track 2 "Sexy Boy" are indexed

#### Scenario: One artist written several ways
- **WHEN** files of "Céline Dion" and "Celine Dion", or of "The Fugees" and "Fugees", or of "Jessie J ft. Brandy" and "Jessie J" are scanned
- **THEN** each pair is one artist

## ADDED Requirements

### Requirement: Duplicates merge
Each scan of a shows or music library SHALL merge the shows, or the artists, that the rules above now make one, and the artists matched to the same MusicBrainz artist whose tag names that artist first ("Pentatonix & Lang Lang") or in another word order ("Ronson, Mark"). The kept row SHALL be the matched one, then the one with the most files, then the oldest; it keeps its metadata and the earliest added date. The merged row's seasons, episodes and albums SHALL join the kept row's (merged with the same season, episode or album when it has one), and its files, watch state (watched on either, plays added up, the latest position), ratings, playlist and collection entries, plays and downloads SHALL move to it. An artist matched to an artist its tag doesn't name first SHALL stay apart.

#### Scenario: A show scanned before as two
- **WHEN** a library holds "Bluey" (seasons 1 and 2) and "Bluey 2018" (season 3, one episode watched) from the same folder, and it is scanned
- **THEN** it lists one "Bluey" with seasons 1, 2 and 3, and that episode is still watched

#### Scenario: An artist tagged with a guest
- **WHEN** artists "Pentatonix" and "Pentatonix & Lang Lang" are both matched to Pentatonix, and the library is scanned
- **THEN** one Pentatonix holds the albums of both

#### Scenario: A wrong match stays apart
- **WHEN** artist "Pink" was matched to Pink Floyd, next to the real Pink Floyd
- **THEN** both stay, so the wrong match can be fixed
