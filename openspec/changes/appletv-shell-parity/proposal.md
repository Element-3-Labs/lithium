# Proposal

## Why

Side by side with the web UI in TV mode, the Apple TV app differed in many small ways: its text fields were tvOS's white pills, "Speak a command" opened a page instead of listening, the sidebar's focus ring was clipped and its menu wasn't the web's, an artist's Play couldn't be reached, the library toolbar wrapped, playlists, tiles, Discover, Requests, the Calendar and About each missed details. The app is meant to mirror the web's TV mode one for one.

## What Changes

- Text fields look like the web's (a bordered box with the focus ring); selecting one opens the tvOS keyboard, where Siri dictates. Search fields keep the magnifier; Discover's has a clear button inside it.
- The connect and sign-in screens show the Lithium logo.
- Voice: "Speak a command" (the sidebar's mic, or holding Play/Pause) listens in place: the keyboard opens for dictation and a pill at the top says "Listening…", then what it heard and what it did. The voice page is removed.
- Sidebar: the focus ring is no longer clipped; rows are rounded like the web's; the logo links to Home; keys enter the Explore row at Search; Requests shows when any server lets the person ask; choosing the page in front scrolls it back to the top; pinned playlists show their covers and open their menu on a long press.
- The person menu follows the web's order (About, Request a feature, Declare an issue; Settings, Customize the sidebar, Your other apps or "Controlling …"; Switch profile), counts the other apps each time it opens and gives the focus back to its button when closed.
- Titles: an artist's Play takes the focus; Up from the grid lands on the actions; streamed episodes show the stream badge; tiles take their row's height and aspect; streamed titles show the stream badge; a station without a logo shows a radio; "Mark watched" and "Mark unwatched" in the menus of movies, shows and videos.
- Library page: the toolbar stays on one line; the letter column scrolls when it outgrows the screen; "other" libraries use the web's wider grid.
- Playlist page and list: the web's rows (number column, play icon on focus, format, a ring around the row, the grip when editable), the cover of the song playing behind the page, the web's search and new-playlist fields.
- Home: New episodes open the episode; shelves say whose server they're on when there are several; no skeleton rows while libraries load; reloads after a title is marked watched.
- Discover: focusing a pill or the search ends the landing on the first tile; "Stream now" reads "Checking sources…" while it adds the title; an album's tracks mark their previews and dim those without one; the title's backdrop is behind its page; the request dialog has the web's cover fallback and three-line message.
- Requests: server pills when several servers let the person ask; Search is the primary button.
- Calendar: Right past Sunday and Left past Monday move a week.
- Other apps: rows draw the web's 2 px ring; "This app" takes the focus while controlling another; the progress track is the web's.
- Notices appear at the top right like the web's toasts, errors in the error tone.
- About: commit and build time, every signed-in server's version, the three links as QR codes. Sponsor and Share stay on About (the web hides them on TVs; on Apple TV it's their only place).

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV app's text fields, voice commands, sidebar, menus and pages follow the web's TV mode in the listed details.

## Impact

`apps/appletv/src` only (components, app routes, lib/voice, lib/queue's notices, app.config.js for the build's commit and time). No server or web change. Tests: the app's vitest suite and typecheck; checked in the tvOS simulator.
