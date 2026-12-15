## ADDED Requirements

### Requirement: Asking for optimized versions
Admins SHALL be able to ask for versions for phones or TVs of a movie, show, season or episode through `POST /api/v1/optimized` (`item_id`, `target`), which SHALL queue each of its video files once and return how many were queued, and to keep a movie or show library optimized through `PUT /api/v1/optimized/libraries/{id}` (`optimize`: `phone`, `tv` or null), after which its movies and episodes, new ones included, SHALL be queued. `GET /api/v1/optimized` SHALL list versions (title, target, state, progress, size, error) and libraries; `DELETE /api/v1/optimized/{id}` SHALL remove a version's file, and a removed version SHALL NOT be made again for its library until asked for again. Non-admins SHALL get `403`.

#### Scenario: A library kept optimized
- **WHEN** an admin keeps the Movies library optimized for TVs
- **THEN** every film in it gets a TV version, made in the background

#### Scenario: Removed stays removed
- **WHEN** an admin removes a version in a library kept optimized
- **THEN** it leaves the list and isn't made again

### Requirement: Making them in the background
A job SHALL make waiting versions one at a time as MP4 with H.264 video and AAC audio (phones: up to 720p and 4 Mb/s, stereo; TVs: up to 1080p and 8 Mb/s, up to 5.1), keeping every audio track. It SHALL wait while something plays and suspend a running conversion until playback stops (on Windows it keeps going), and it SHALL show on the Jobs page, where it can be paused. A file that already plays as such SHALL be marked `not_needed`; a version whose library file changed SHALL be made again.

#### Scenario: Already fine
- **WHEN** a version for phones is asked for an H.264 720p film with AAC stereo
- **THEN** it is marked not needed and no copy is made

### Requirement: Playback takes a version
When playback of a library file would convert its video, and a ready version of the current file plays without converting its video, the server SHALL play the version instead (the TV one first), say so in the reasons, keep the file's audio track numbers and subtitle tracks, and serve subtitles from the library file. Burned-in subtitles SHALL keep using the library file.

#### Scenario: An MPEG-2 film on a browser
- **WHEN** a browser plays an MPEG-2 film with a ready version for phones
- **THEN** the session plays the version without converting, its reasons name the optimized version, and the film's subtitles still show
