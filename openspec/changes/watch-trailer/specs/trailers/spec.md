## ADDED Requirements

### Requirement: A title's trailer
A movie or show SHALL offer Watch trailer on its page in every app (on phones, in its "⋯"), when it has a trailer: a local trailer file first, else the YouTube trailer TMDB lists for it.

#### Scenario: A local trailer
- **WHEN** a movie folder holds `Heat (1995).mkv` and `Heat (1995)-trailer.mkv`
- **THEN** the library has one Heat with one file, and its page offers Watch trailer, which plays the trailer file in Lithium's player

#### Scenario: A TMDB trailer in a browser
- **WHEN** a matched movie has no local trailer and TMDB lists a YouTube trailer for it
- **THEN** its page offers Watch trailer, which plays it in the YouTube player

#### Scenario: No trailer
- **WHEN** a title has neither
- **THEN** no Watch trailer shows

### Requirement: Trailers on the Apple TV
The Apple TV SHALL play a title's trailer in its own player: the server prepares it as an MP4 (a local file as is or converted, a YouTube trailer fetched by the server).

#### Scenario: A YouTube trailer on the Apple TV
- **WHEN** the person chooses Watch trailer on a movie with only a TMDB trailer
- **THEN** the server fetches it, the Apple TV plays it, and Menu returns to the movie

#### Scenario: A trailer that can't be fetched
- **WHEN** the server can't fetch it
- **THEN** the person is told the trailer can't play here, and the page stays usable

### Requirement: Prepared trailers are bounded and private
Only people who can see a title SHALL be able to prepare or read its trailer, and prepared trailers SHALL take at most a fixed amount of disk, the least recently read going first.

#### Scenario: Someone without the library
- **WHEN** a person without access to the movie's library asks for its trailer
- **THEN** the server answers not found
