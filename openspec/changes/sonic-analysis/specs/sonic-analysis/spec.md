## ADDED Requirements

### Requirement: Listening to songs
The server SHALL listen to every song in a background job: the song's newest file, up to three 10-second excerpts at 32 kHz mono (one from the middle for songs under 40 s), turned into vectors by the audio model and averaged. It SHALL store the vector in `track_sounds` with the file and the model it came from, and listen again when the file or the model changes. A song it can't decode SHALL keep the error and not be retried until its file changes. The job SHALL pause during playback, and start after each library scan. The model SHALL come from `LITHIUM_SONIC_MODEL` when set, else from the data folder, downloaded there once and checked against its SHA-256. Without the model, the job SHALL stop and say the audio model isn't available.

#### Scenario: A new song
- **WHEN** a scan adds a song
- **THEN** the job listens to it and stores its vector, and the song shows in "Sounds like this" for the songs that sound alike

#### Scenario: No model
- **WHEN** the model can't be downloaded
- **THEN** the job stops with "the audio model isn’t available", and nothing else changes

### Requirement: Songs and artists that sound alike
`GET /api/v1/items/{id}/sounds-like` SHALL take a song, an album or an artist the person can see, and answer the songs nearest to its songs' average sound (its own songs left out, up to `limit`) and up to 12 artists with at least two songs nearest to it (its own artist left out), all among what the person can see. It SHALL answer `analyzed: false` and nothing else while none of its songs is listened to.

#### Scenario: An artist's sound-alikes
- **WHEN** Alex opens Daft Punk's page and Justice's songs sound closest
- **THEN** "Sounds like this" lists Justice's songs first and Justice among the artists that sound alike, and no Daft Punk song

#### Scenario: Hidden songs
- **WHEN** a song that sounds alike is in a library the person can't see
- **THEN** it is not listed

### Requirement: Radio by sound
A radio's source SHALL accept `sound` (a song, an album or an artist). Its songs SHALL come from the songs nearest to the source's sound, blended with what just played, shuffled among the closest. A mix's rules SHALL accept up to 20 `sound` items. While none of the source's songs is listened to, the radio SHALL play as a radio seeded from it.

#### Scenario: A radio by sound
- **WHEN** Alex starts "Radio by sound" from Daft Punk
- **THEN** the radio plays songs that sound like Daft Punk's, not the ones far from them

#### Scenario: Before listening
- **WHEN** Alex starts it from a song not listened to yet
- **THEN** it plays as the song's radio

### Requirement: A path between two songs
`POST /api/v1/sonic/path` SHALL take two different songs the person can see (`from`, `to`) and a number of `steps` (3–50, default 12), and answer songs from `from` to `to`, each nearest to a point a step further from the first song's sound towards the second's, none twice. It SHALL answer `400` for the same song, other kinds or steps out of range, and `409` while either song isn't listened to. The apps SHALL offer "Path here from the song playing" on a song, which queues the path after the song playing, and say what to do when no song of that server is playing.

#### Scenario: From one song to another
- **WHEN** a Daft Punk song plays and Alex picks "Path here from the song playing" on a Muse song
- **THEN** the songs leading from one to the other are queued after it, ending on the Muse song

#### Scenario: Nothing playing
- **WHEN** nothing plays
- **THEN** the app says to play a song first, and queues nothing
