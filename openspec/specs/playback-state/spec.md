# playback-state Specification

## Purpose
Remembers, for each user separately, where they stopped in each item, what they have watched, and what they are in the middle of, so playback resumes anywhere.

## Requirements

### Requirement: Progress reporting
`PUT /api/v1/items/{id}/progress` with a position and the item's duration (seconds) SHALL store the position and the time of play for the signed-in user only, on playable items (movie, episode, track, video). When the position is past 90% of the duration the item SHALL become watched, its play count SHALL increase by one, and its resume position SHALL reset to 0. Negative or non-finite values SHALL respond `400`; other item kinds SHALL respond `400`.

#### Scenario: Resume later
- **WHEN** a user reports position 1200 of 6000 seconds for a movie
- **THEN** the movie shows resume position 1200 for that user, and no position for other users

#### Scenario: Finishing marks watched
- **WHEN** a user reports position 5700 of 6000 seconds
- **THEN** the movie is watched, its play count is 1 and its resume position is 0

### Requirement: Watched state
`PUT /api/v1/items/{id}/watched` and `DELETE /api/v1/items/{id}/watched` SHALL mark an item watched or unwatched for the signed-in user. For a show, season, artist or album the change SHALL apply to every playable item below it. Marking watched SHALL reset the resume position; marking unwatched SHALL also reset it.

#### Scenario: Mark a season watched
- **WHEN** a user marks season 1 of a show watched
- **THEN** every episode of season 1 is watched for that user

### Requirement: User state in item responses
Item responses SHALL include, for the signed-in user, the resume position, the duration last reported with progress (or `null`), whether the item is watched, the play count and the last played time. For items with children they SHALL include the number of playable items below that are not watched.

#### Scenario: Unwatched count
- **WHEN** a user watched 3 of 10 episodes of a show
- **THEN** the show reports 7 unwatched items for that user

#### Scenario: Resume bar
- **WHEN** a user reported position 1200 of 6000 seconds
- **THEN** the item reports position 1200 and duration 6000, so a client can draw 20% progress

### Requirement: Continue watching
`GET /api/v1/me/continue` SHALL list the signed-in user's playable items that have a resume position and are not watched, except songs (they start over), and each show watched in the last 90 days whose episode after the furthest one watched exists and isn't started (a started one is listed itself, so a show comes once). Such a show SHALL be listed as the show, with `up_next`: that episode's season and episode numbers and its title. The list SHALL be most recently played first (a show by its latest played episode), at most 20, only from libraries the user can see. The apps SHALL caption such a show "Next: S01E04 · <title>", and its tile SHALL open the show's page, whose Play button plays that episode; the show SHALL stay in "New episodes for you" too.

#### Scenario: Half-watched movie
- **WHEN** a user stopped a movie half-way
- **THEN** the movie is first in their continue watching list, and not in other users' lists

#### Scenario: Songs aren't continued
- **WHEN** a user stopped a song half-way
- **THEN** it isn't in their continue watching list

#### Scenario: Between two episodes
- **WHEN** a user watched S01E01 to S01E03 of a show to their end
- **THEN** Continue watching lists the show, captioned "Next: S01E04 · <title>", and choosing it opens the show page with "Play S1 · E4"

#### Scenario: The next episode started
- **WHEN** that user then stops S01E04 half-way
- **THEN** Continue watching lists S01E04, and not the show as well

### Requirement: Crossfade between videos
The person SHALL be able to set a crossfade between videos, from 0 (Off, the default) to 12 seconds, kept and synced like the crossfade between songs. When a queued video is followed by another queued video, the app SHALL start the next video's sound that many seconds before the first ends (never more than half of either), rising from silence while the first one's falls; the first video's picture SHALL stay until its end, then the next video SHALL show at the point its sound reached. Where the device can't play two videos at once, the setting SHALL say so and videos SHALL follow each other as without it.

#### Scenario: Clips back to back
- **WHEN** a 4 s crossfade is set and the queue plays two clips
- **THEN** in the first clip's last 4 s both sound, only the first one shows, and at its end the second one shows about 4 s in

#### Scenario: Off
- **WHEN** the crossfade between videos is Off
- **THEN** one video plays at a time

#### Scenario: A TV's browser
- **WHEN** the Playback settings open in a smart TV's browser
- **THEN** the crossfade between videos says it isn't available on this device

### Requirement: Paused when the computer wakes
When the computer running the app (the desktop app or a browser) wakes from sleep, the app SHALL pause every song and video playing, and for 10 seconds SHALL keep anything from starting that the person didn't start with a click or a key.

#### Scenario: A song played into sleep
- **WHEN** a song plays, the computer sleeps, then wakes
- **THEN** the song is paused, and Play from the person plays it again

#### Scenario: Headphones reconnect on waking
- **WHEN** something asks the song to play within 10 seconds of waking, without a click or a key
- **THEN** it stays paused

#### Scenario: A film played into sleep
- **WHEN** a film plays, the computer sleeps, then wakes
- **THEN** the film is paused

### Requirement: Crossfade from the queue
The queue panel SHALL have a Crossfade button that shows the length applying to what's playing (the videos' when a video plays, the songs' otherwise) beside its icon, "6 s" or "Off", named "Crossfade · 6 s" or "Crossfade · Off" (so the toolbar stays on one line), and opens Between songs (its length and "Not within an album") and Between videos: the settings of Settings → Playback, changed in both places at once and synced as they are. It SHALL show only the crossfades the device can do: songs not on the iPhone, videos only where two videos can play at once; with neither, there SHALL be no button. The Apple TV's queue SHALL offer the videos' crossfade only. The button and its controls SHALL be usable with a D-pad.

#### Scenario: Changing the songs' crossfade while listening
- **WHEN** a person opens the queue, then Crossfade, and sets Between songs to 4 seconds
- **THEN** the button reads "4 s" (named "Crossfade · 4 s"), and Settings → Playback shows 4 seconds

#### Scenario: A TV shell
- **WHEN** the queue's Crossfade is opened in a smart TV shell
- **THEN** it offers Between songs, not Between videos

### Requirement: Riding out a quiet stream
A web player SHALL open a converted stream again where it is only when nothing more has loaded for 20 s, more is left to load, and less than 30 s is loaded ahead of the playing point. The Apple TV player SHALL NOT watch what's loaded ahead (its player stops loading once it holds enough, which reads as stuck): it SHALL open a stream again only when the player has waited for data for 15 s, or failed. A player SHALL say "Reconnecting…" only once the server has failed to answer for 5 s, so after two failed checks at least; a stream opened again with the server answering, or one slow answer, SHALL show the loading spinner alone.

#### Scenario: Enough loaded ahead
- **WHEN** an Apple TV plays an episode whose remaining minutes are all loaded, and loads nothing more
- **THEN** it plays to the end, with no new stream and no "Reconnecting…"

#### Scenario: A lost request
- **WHEN** a web player's segment request is lost and what's loaded ahead falls below 30 s with nothing more loading for 20 s
- **THEN** the stream opens again where it is, with the spinner only

#### Scenario: One slow answer
- **WHEN** the player checks the server once and the check times out, and the next check answers
- **THEN** the player shows the spinner alone

#### Scenario: The server gone
- **WHEN** the server hasn't answered for 5 s while the player waits for data
- **THEN** the player shows "Reconnecting…" until it answers

### Requirement: Sound after a long silence
While nothing plays, the web UI SHALL let its audio output sleep within a minute, and SHALL wake it when a song or a video starts, so music is heard however long the app stayed hidden or silent before.

#### Scenario: The window hidden for hours
- **WHEN** music through the equalizer or "React to the music" is paused, the window stays hidden until the system freezes its page, then the person comes back and presses Play
- **THEN** the song is heard

#### Scenario: Nothing plays
- **WHEN** the last song is paused and no key is pressed for a minute
- **THEN** no audio context of the page is running

#### Scenario: Between two songs
- **WHEN** a song ends and the next one of the queue starts
- **THEN** the audio output stays awake
