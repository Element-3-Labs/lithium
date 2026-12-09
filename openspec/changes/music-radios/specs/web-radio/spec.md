# Spec Delta

## ADDED Requirements

### Requirement: Radios in Radio libraries
A Radio library SHALL also hold radios: items of kind `mix`, with a name and rules, listed with its stations by `GET /api/v1/libraries/{id}/items` (their rules as `mix_rules`). The rules SHALL be: `libraries` (music libraries to draw from; empty means every music library the listener can see), `genres` (any of them), `year_from`, `year_to`, `favorites_only`, `min_own_rating` (0–10, the listener's own rating), `played` (`any`, `never`, or `not_lately`: played before, but not in the last 90 days), `seeds` (artist, album or track ids) and `discovery` (0 familiar to 100 new to you, default 30). Rules SHALL be checked (at most 50 libraries, 20 genres of 1–100 characters, 20 seeds; years 0–3000 in order; rating 0–10; discovery 0–100) and refused with 400 otherwise. `POST /api/v1/libraries/{id}/mixes` (`{ name, rules }`), `PATCH /api/v1/mixes/{id}` and `DELETE /api/v1/mixes/{id}` SHALL be for owners and admins only (403 for others); adding to a library that isn't a Radio library SHALL be refused with 400. On save, the radio's poster SHALL be a 2×2 mosaic of the covers of the first albums it plays.

#### Scenario: Making a radio
- **WHEN** an admin saves a radio "House" with the genre House
- **THEN** it is in the Radio library as a `mix` with its rules, and its poster is a mosaic of album covers

#### Scenario: Users only listen
- **WHEN** a person with the user role makes, edits or removes a radio
- **THEN** the answer is 403, and they still see and play the library's radios

### Requirement: Picking a radio's next tracks
`POST /api/v1/radio/next` with `{ source, exclude }` SHALL return up to 10 tracks to play next, each with its album and artist. `source` SHALL be one of `{ mix: id }` (a saved radio), `{ seed: id }` (Start radio from an artist, album or track), `{ suggested: key }` (a ready-made radio) or `{ rules }` (unsaved rules, to preview). `exclude` (at most 500 track ids, in play order, newest last) SHALL never come back while other tracks match. Tracks SHALL be music tracks the listener may see that match the rules, drawn at random with weights from the dial: toward familiar, more weight to tracks they played often, their favourites (the track, its album or its artist) and their high own ratings; toward new, more weight to tracks they never played and to artists they rarely play. No artist SHALL come twice within 3 tracks, counting the last 3 excluded; when too few tracks remain, the spacing SHALL relax, then excluded tracks SHALL come back. Seeds SHALL widen the pool to the seeds' artists, the artists ListenBrainz finds similar to them (matched by MusicBrainz id, asked by the server and kept 30 days), and tracks sharing a seed's genres within 5 years of it; without ListenBrainz, seeds SHALL still give their artists, genres and years.

#### Scenario: Familiar and new
- **WHEN** the dial is at familiar
- **THEN** tracks the listener played often come up more than tracks never played, and the reverse at new to you

#### Scenario: Offline seeds
- **WHEN** a radio starts from an album and ListenBrainz can't be reached
- **THEN** it plays the album's artist and tracks of its genres from nearby years

#### Scenario: No access, nothing
- **WHEN** a listener without access to a music library plays a radio drawing from it
- **THEN** no track of that library comes back

### Requirement: Made for you
`GET /api/v1/radio/suggested` SHALL return ready-made radios for the listener, computed and never stored, each with `key`, `title`, `rules` and up to 4 album ids for its cover: one per genre they play most (up to 6; the library's commonest genres before they played anything), Rediscover (favourites and often played, not played lately) when any, New to you (discovery 100), Your favourites when they have favourite music, and their two most played decades. The Radio library page SHALL show them first as a "Made for you" row; selecting one SHALL play it, and owners and admins SHALL be able to save one as a radio from its menu.

#### Scenario: Following play history
- **WHEN** a listener played mostly House
- **THEN** "House" is among their suggested radios

### Requirement: Playing a radio
Playing a radio (a tile, a Made for you card, or Start radio from an artist, album or track in its menu, the command palette or by voice) SHALL replace the queue with its first tracks; when 3 or fewer are left, the app SHALL ask for more and append them, and the queue SHALL never stop at its end while it is a radio. Shuffle and repeat SHALL be hidden, the queue panel and Next SHALL stay, the music bar SHALL say "Radio · <name>", and playing anything else SHALL end the radio. Radio tiles SHALL show their mosaic and "Radio", and work with a D-pad like station tiles. Owners and admins SHALL make a radio in Add stations' "Make a radio" tab (name, libraries, genres, years, favourites only, minimum rating, played, the Familiar ↔ New to you slider, and a preview of 10 picks), and edit or remove it from its tile's menu.

#### Scenario: Endless
- **WHEN** a radio plays to the last tracks of its queue
- **THEN** more tracks are appended and the music goes on

#### Scenario: Start radio from an album
- **WHEN** a person chooses Start radio in an album's menu
- **THEN** the album's artist and similar music play as a radio, with no shuffle or repeat
