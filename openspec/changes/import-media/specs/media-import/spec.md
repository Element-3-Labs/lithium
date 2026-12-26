## ADDED Requirements

### Requirement: Media uploaded by an admin
Admins SHALL be able to upload files into a movie, show, music or home video library that has a folder. One import SHALL be one title: a movie or a video, a show's episodes, or an album's tracks, with their subtitles, lyrics and covers. The upload SHALL come in pieces, each at the byte the file has reached, so that it goes on after a cut or a restart; uploads nobody goes on with for 7 days SHALL be deleted. Files the library can't hold, more bytes than announced, and uploads that don't fit on the disk SHALL be refused.

#### Scenario: An upload is cut
- **WHEN** the connection drops in the middle of a file
- **THEN** what arrived is kept, and the upload goes on from there

#### Scenario: A piece at the wrong place
- **WHEN** a piece is sent at another byte than the file has reached
- **THEN** the server answers 409 with the bytes received and changes nothing

#### Scenario: Not an admin
- **WHEN** a user who isn't an admin starts an import
- **THEN** the server answers 403

### Requirement: Uploaded media filed as what it is
An import SHALL be finished by matching it to its provider's title, by joining it to a show or an album of the library, or by describing it by hand. Its files SHALL be named with the library's naming and never overwrite a file. A title described by hand SHALL be kept beside the media in an NFO and a poster, unless the folder has its own; an album's tags SHALL be written in the server's copy. A title by hand that the library would take for one it has SHALL be refused.

#### Scenario: A documentary TMDB doesn't have
- **WHEN** an admin imports a video with a title, a year, a summary and a poster
- **THEN** the library has the title with that info, and its folder holds the video, an NFO and the poster

#### Scenario: A film on TMDB
- **WHEN** an admin imports a video and chooses its film on TMDB
- **THEN** the title is that film, whatever the file's name

#### Scenario: More episodes of a show
- **WHEN** an admin imports episodes into a show the library has
- **THEN** they are filed in that show's folder

#### Scenario: An album without tags
- **WHEN** an admin imports tracks without tags and names the album, its artist and the tracks
- **THEN** the library has that album, and its files carry those tags
