# Spec Delta

## Purpose
Linking two Lithium servers, so that one server's admin can give their own people a friend's movies and shows inside their usual libraries, without those people dealing with the other server.

## ADDED Requirements

### Requirement: Link codes
An admin SHALL be able to create a link code that names:
- the libraries it shares (movies, shows or other videos);
- optionally, a maximum number of simultaneous streams;
- optionally, a bitrate cap.

A code SHALL:
- be single use;
- expire after 1 to 30 days (7 by default);
- be listed while pending, and revocable.

Only its hash SHALL be stored. Repeated failures on a code SHALL be throttled.

#### Scenario: Code made
- **WHEN** Edgar, admin of Den, creates a link code sharing Den's Films library with at most 2 streams
- **THEN** he gets a code to send, and it is listed as pending until used or revoked

#### Scenario: Non-admin
- **WHEN** a user who isn't an admin asks for a link code
- **THEN** the server answers `403`

### Requirement: Linking
An admin SHALL be able to link their server with a link code. Linking SHALL be done by their server with the code's server, over an iroh connection whose handshake proves both servers' keys.

The sharing server SHALL:
- claim the code once;
- create or reuse one account for the linking server, identified by its key and always role `user`;
- grant that account the code's libraries;
- return a token for it.

The linking server SHALL store:
- the link: the other server's key, names and token, with the token encrypted at rest;
- the shared libraries.

A code redeemed over plain HTTP, reused, expired or revoked SHALL be refused. Both servers SHALL check that they speak a compatible link version. When they don't, linking SHALL say which server needs updating.

#### Scenario: Servers linked
- **WHEN** Olivier's admin pastes Den's code
- **THEN** Den has one account "Olivier's server" with the Films library, and Olivier's server lists Den with Films to map

#### Scenario: Code reused
- **WHEN** a second server presents a code already used
- **THEN** it gets `409` and no link is made

#### Scenario: Over plain HTTP
- **WHEN** the redemption is posted to Den's HTTP port
- **THEN** Den answers `403`

#### Scenario: Versions apart
- **WHEN** Den runs a link version Olivier's server doesn't support
- **THEN** linking fails with a message naming the server to update, and nothing is stored

### Requirement: Library mapping
For each library shared with it, the linking server's admin SHALL choose one:
- one of their own libraries of the same kind;
- a new library named after the shared library and its server;
- not shown.

A new link's libraries SHALL default to "not shown". Changing a mapping SHALL move the linked titles without changing anyone's watch state.

#### Scenario: Films into Movies
- **WHEN** the admin maps Den's Films into their Movies library
- **THEN** Den's films appear in Movies, among the server's own

#### Scenario: Not shown
- **WHEN** a shared library is set to "not shown"
- **THEN** none of its titles appear anywhere on the linking server

### Requirement: Linked titles
The linking server SHALL keep a copy of each mapped library's titles: their metadata ids, rating, seasons and episodes, and each file's quality (resolution, HDR, audio, size and length).

**Matching titles:**
- A linked title that matches one of the server's titles by TMDB id, else IMDb id, else TVDB id, SHALL be that title, with the linked file as one more source.
- An episode SHALL match by its show and its season and episode numbers.
- A linked title with no match SHALL become a title in the mapped library whose only sources are linked.
- Linked titles SHALL take their metadata and artwork as the server's own titles do.

**Keeping the copy current:**
- The copy SHALL follow the sharing server's changes within a minute while the link is reachable, and SHALL be checked in full at least every 6 hours.
- A file removed there SHALL remove its source.
- A title left with no source SHALL be removed, keeping its people's watch state as a removed file does.

#### Scenario: Same film on both servers
- **WHEN** Den shares "Heat" (TMDB 949) and Olivier's server has "Heat" too
- **THEN** search and the Movies library show one "Heat", with two sources

#### Scenario: Film only on Den
- **WHEN** Den shares "Ronin" and Olivier's server doesn't have it
- **THEN** "Ronin" is in Movies with one source, from Den

#### Scenario: Removed on Den
- **WHEN** Den deletes its only file of "Ronin"
- **THEN** "Ronin" is gone from Olivier's server within a minute, and comes back with the same watch state if Den adds it again

### Requirement: Access and state stay local
People SHALL see linked titles only through the linking server's own library access, profiles and parental limits, as for its own titles.

The following SHALL be kept on the linking server, on its own title:
- progress;
- watched;
- ratings;
- favorites;
- Continue watching.

The sharing server SHALL receive no person's name or id: it SHALL see only the link's account.

#### Scenario: Not granted
- **WHEN** Sam has no access to Movies on Olivier's server
- **THEN** Sam sees none of Den's films mapped into Movies

#### Scenario: Kids' limit
- **WHEN** a profile limited to PG-13 browses Movies
- **THEN** Den's R-rated films don't show, as for the server's own

#### Scenario: Progress at home
- **WHEN** Sam stops "Ronin" (Den's source) at 40 minutes
- **THEN** Olivier's server keeps Sam's position, and Den records nothing about Sam

### Requirement: Playing a linked source
**Choosing the source:**
- A title with several sources SHALL play the best one by default: the highest resolution, then HDR, then the server's own file.
- A source that is unreachable, or whose link is at its stream maximum, SHALL be skipped.
- People SHALL be able to choose the source; a linked source SHALL be labelled with its server's name.

**Playing it:** to play a linked source, the linking server SHALL open the playback session on the sharing server with the link's token, passing along the app's capabilities, start position and chosen streams. It SHALL return that session with URLs the app can reach:
- the sharing server's own address when it has one the app can use;
- else URLs through the linking server, which relays the stream.

The link's token SHALL never be sent to an app.

#### Scenario: Best source
- **WHEN** Olivier's "Heat" is 1080p and Den's is 4K HDR, and Sam's app plays 4K
- **THEN** Sam's play starts on Den's source

#### Scenario: Choosing
- **WHEN** Sam picks the source "Heat · 1080p · Olivier's server"
- **THEN** it plays from his own server

#### Scenario: Direct stream
- **WHEN** Sam plays Den's source and Den has an HTTPS address
- **THEN** the session's URLs are on Den's address, and the app's requests to Den carry no Lithium token

#### Scenario: Den unreachable
- **WHEN** Den is off and Sam opens "Heat"
- **THEN** it plays his server's own file; "Ronin" shows "On Den, not reachable now" and doesn't try to play

### Requirement: Limits on the sharing side
The sharing server SHALL apply the link's limits to the link's account:
- a play beyond the stream maximum SHALL be refused with a message naming the limit;
- streams SHALL be converted to stay under the bitrate cap.

The sharing server's admin SHALL be able to:
- change the shared libraries and the limits at any time;
- see the link's current streams and recent titles.

#### Scenario: Stream maximum
- **WHEN** a link allowed 2 streams already has 2, and a third is asked for
- **THEN** Den refuses it, and the linking server plays another source or says "Den is busy"

#### Scenario: Library unshared
- **WHEN** Edgar stops sharing Films with Olivier's server
- **THEN** Films' titles leave Olivier's server within a minute

### Requirement: Removing a link
Either server's admin SHALL be able to remove a link.
- **Removed on the sharing side:** its account and tokens SHALL be deleted. From then on the linking server SHALL be refused, and SHALL mark the link removed.
- **Removed on the linking side:** it SHALL tell the sharing server when it is reachable, and forget the token.

In both cases the linking server SHALL remove the link's sources and titles, keeping its people's watch state.

#### Scenario: Removed by the friend
- **WHEN** Edgar removes the link to Olivier's server
- **THEN** Olivier's server shows the link as removed, Den's titles disappear, and the people's history of them stays
