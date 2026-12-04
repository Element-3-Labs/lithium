## ADDED Requirements

### Requirement: Choosing what a video keeps
Before keeping a movie, episode, season or show offline, the app SHALL ask for:
- the audio languages to keep (at least one), among those its files have;
- subtitles: none, forced only, or chosen languages;
- the quality: the same as the server, or 720p.

The dialog SHALL be pre-filled from the person's last choice on that device, else from their audio language and subtitle settings, and SHALL show the estimated size and the device's free space. The choice SHALL apply to every file the title keeps, including episodes added later. Languages a file doesn't have SHALL be skipped for it, and a file with none of the chosen languages SHALL keep its default audio track.

#### Scenario: A movie in two languages
- **WHEN** a person keeps a movie offline with English and French audio and French subtitles
- **THEN** the device gets one video with both audio tracks and a French subtitle file, and the player offers them without a network

#### Scenario: A show
- **WHEN** a person keeps a show with only French audio
- **THEN** every episode, including one added later, is kept with its French track only

### Requirement: Same-quality copies
At the same quality as the server, a kept video SHALL NOT have its picture re-encoded. The server SHALL rewrap it into MP4 with the chosen audio tracks: each copied when the device plays it, else converted to AAC. The original file SHALL be downloaded as it is when the device plays it and every audio track is chosen. Choosing an image subtitle SHALL burn it into the picture, and that re-encodes the video.

#### Scenario: An MKV with DTS
- **WHEN** a person keeps an H.264 MKV with an English DTS 5.1 track
- **THEN** the copy has the same H.264 picture and an AAC 5.1 English track

### Requirement: Subtitles kept offline
Chosen text subtitles (embedded or next to the file) SHALL be kept as WebVTT files on the device, downloaded with the video, removed with it, and offered by the player when it plays the kept copy.

#### Scenario: Forced subtitles offline
- **WHEN** a person keeps a movie with "forced only" and plays it in airplane mode
- **THEN** the forced subtitles show, from the device

### Requirement: Changing a kept video's choice
A kept video SHALL offer "Change languages…", opening the same dialog with its current choice. Saving SHALL update the kept files: a changed audio choice or quality downloads the video again, and changed subtitles only fetch or remove subtitle files.

#### Scenario: Adding subtitles later
- **WHEN** a person adds English subtitles to a movie already kept
- **THEN** only the subtitle file downloads, and the video stays
