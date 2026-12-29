# web-ui Specification

## Purpose
The server web UI lets the owner set up a Lithium server and run it from a browser, a phone, or the TV apps' web view: first-run setup, sign-in, libraries, users, settings, and simple browsing and playback.

## Requirements

### Requirement: Served by the server
The web UI SHALL be a static single-page build. `lithium-server` SHALL serve it from its web UI directory, and there it SHALL talk only to that server's `/api/v1` API and event stream.

The same build SHALL also run inside the platform apps (desktop, Android TV, Tizen, webOS, Xbox). There:
- it SHALL first ask for a server's address and check that a Lithium server answers there;
- it SHALL remember the address;
- it SHALL then talk only to that server.

#### Scenario: Open the server in a browser
- **WHEN** a user opens `http://<server>:8730/` with the web UI build configured
- **THEN** the web UI loads without any other web server

#### Scenario: First start in an app
- **WHEN** someone opens the Android TV app for the first time
- **THEN** it asks for the server's address, checks it, and then shows sign-in for that server

#### Scenario: Wrong address in an app
- **WHEN** the address doesn't answer as a Lithium server
- **THEN** the app says so and doesn't save it

### Requirement: First-run setup
When the server reports that setup is needed, every route SHALL lead to a setup wizard with these steps: create the owner account; add a first library by choosing its kind, a name and a folder from a folder browser; optionally enter a TMDB API key, with one sentence explaining what it is for and a link to get one; finish. The owner SHALL be signed in after the first step. Each step SHALL validate input and show the server's error messages next to the field they concern.

#### Scenario: Blank server to first library
- **WHEN** a new owner completes the wizard, choosing `/media/movies` in the folder browser
- **THEN** they land on Libraries, signed in, with the Movies library scanning

#### Scenario: Skip the TMDB key
- **WHEN** the owner skips the TMDB step
- **THEN** setup finishes, and the setup checklist keeps offering the TMDB key

### Requirement: Sign-in and session
Without a session, the web UI SHALL show a sign-in page; after signing in it SHALL return to the page the user wanted. Sign-out SHALL end the session. When any request returns `401` the web UI SHALL return to the sign-in page.

#### Scenario: Session revoked elsewhere
- **WHEN** a user's device session is revoked from another device and they click anything
- **THEN** they are taken to the sign-in page

### Requirement: Navigation shell and setup checklist
Every signed-in page SHALL share one sidebar navigation that collapses into a menu on narrow screens. From the top, it SHALL show:
- the logo;
- Home and Search, then the libraries of every server (no section title);
- at the bottom: Servers (for owners and admins, listing their servers by name), Settings, the signed-in person (an icon-sized avatar and name, styled like the other entries) and Switch profile when other profiles exist.

Until setup is complete (owner, at least one library, a TMDB key, more than one account), admins SHALL see a checklist naming the next step with a button that does it; hiding the checklist SHALL be remembered with the account.

#### Scenario: Next step is the TMDB key
- **WHEN** an admin has a library but no TMDB key
- **THEN** the checklist names "Add a TMDB key" as the next step with a button that opens that setting

#### Scenario: Libraries come right after Search
- **WHEN** a person with a Movies and a TV Shows library looks at the sidebar
- **THEN** Movies and TV Shows follow Search directly, and Servers and Settings sit at the bottom

### Requirement: Libraries management
Admins SHALL see each library as a card with sample artwork, its item count, and a plain-language status: scanning with progress, items waiting for metadata, folder unavailable, or up to date. They SHALL be able to add a library (kind, name, folders via the folder browser), edit its name and folders, start a rescan, manage which users can see it, and delete it after confirming that files on disk are not touched. Card statuses SHALL update live from server events without reloading.

#### Scenario: Live scan
- **WHEN** a scan runs while the Libraries page is open
- **THEN** the card shows scanning, then the updated counts when the scan finishes, without a reload

#### Scenario: Delete confirmation
- **WHEN** an admin deletes a library
- **THEN** a confirmation says files on disk are not touched before anything is deleted

### Requirement: Browse and play
Users SHALL browse a library they can see as a grid of posters with search, open an item to see its artwork, overview, year, children (seasons, episodes, albums, tracks) and watched state, and play any file in the browser: the player SHALL send the browser's capabilities, play the server's decision (direct, or HLS for direct stream and transcode), resume from the saved position and report progress while playing. The player SHALL offer audio track, subtitle and quality choices, and SHALL show the server's message when playback cannot start.

#### Scenario: Resume in the browser
- **WHEN** a user starts a movie they stopped at 20 minutes
- **THEN** playback starts at 20 minutes, and the position keeps being saved while it plays

#### Scenario: Sound for every file
- **WHEN** a user plays an MKV whose audio is Dolby Digital in Chrome
- **THEN** the movie plays with sound

### Requirement: Users and settings
Admins SHALL list, create, edit (display name, role, password reset) and delete accounts, with the same rules the API enforces. Every user SHALL be able to change their display name and password and see and sign out their devices. Settings → Account SHALL end with "Sign out", which signs this device out of every server while keeping them listed. Admins SHALL set the TMDB key (never displayed after saving) and the metadata language.

#### Scenario: Add a household member
- **WHEN** the owner creates the account "kid" and grants it the Movies library
- **THEN** "kid" can sign in and sees only Movies

#### Scenario: Sign out
- **WHEN** a person chooses Sign out in Settings → Account
- **THEN** the device is signed out of all their servers and shows the sign-in page

### Requirement: Simple by default
Server paths, ids, provider ids and expert fields SHALL be hidden unless the user's **Advanced** preference is on; the preference is stored with the account, so it follows the user to every device. The "Advanced settings" switch SHALL sit at the top right of the Settings pages and of a server's settings sections. Copy SHALL use plain words ("folder", "posters", "can see") instead of technical terms.

#### Scenario: Advanced off
- **WHEN** Advanced is off
- **THEN** library cards and item pages show no server paths or ids

#### Scenario: Where the switch is
- **WHEN** an admin opens a server's Indexers settings
- **THEN** "Advanced settings" shows to the right of the server's name

### Requirement: Usable on a TV
Every interactive element SHALL be reachable and operable with arrow keys, Enter and Escape alone, with a clearly visible focus indicator. With `?tv=1` (remembered for the session) the UI SHALL scale for viewing from about 3 metres. The layout SHALL work from a 360-pixel-wide phone to a 1920-pixel TV.

#### Scenario: D-pad navigation
- **WHEN** a user on a TV presses the right arrow on a focused library card
- **THEN** focus moves to the card to its right and stays visible

### Requirement: Adapts to artwork
On an item page, and around the focused item in browse grids and TV mode, the web UI SHALL tint its background, accent colour and focus indicator from that item's artwork palette, transitioning smoothly (no transition with reduced motion). The player SHALL use the palette of the title playing, following it when Up next or the episode list switches episodes, and SHALL give back the colours of the page under it when it closes. Text SHALL keep at least WCAG AA contrast against the tinted background. Items without a palette SHALL use the default theme, or keep the colours around them in the player.

#### Scenario: Movie page takes the poster's colours
- **WHEN** a user opens a movie whose poster is mostly deep blue with an orange title
- **THEN** the page background turns deep blue and buttons and focus take the orange accent

#### Scenario: No artwork
- **WHEN** an item has no poster
- **THEN** the page uses the default charcoal and amber theme

#### Scenario: Next episode in the player
- **WHEN** Up next starts an episode with a different palette
- **THEN** the player's accent changes to that episode's, and closing the player brings back the title page's accent

### Requirement: Smooth page transitions
Page changes SHALL cross-fade.

Opening a movie, show, season or episode from its poster SHALL move that poster into the detail page's poster. Going back SHALL move it into its tile when the tile is on the page.

The detail page SHALL appear with its content when the data arrives within about 400 ms, and with a skeleton otherwise.

With `prefers-reduced-motion` set, pages SHALL change without animation. Browsers without view transitions SHALL change pages without animation.

#### Scenario: Open a movie
- **WHEN** a user selects a movie poster in a library
- **THEN** the poster grows into the detail page's poster, while the rest of the page fades in with its content

#### Scenario: Reduced motion
- **WHEN** the user's system asks for reduced motion
- **THEN** the detail page appears without animation

### Requirement: Several servers
The web UI SHALL keep, on the device, a list of servers the person is signed in to, each with its own session. When a server serves the page, it SHALL be the first entry. "Add a server" SHALL ask for an address, check that a Lithium server answers there, and show that server's sign-in. Settings → Servers SHALL list the servers, sign in to one again, and remove one. A server that refuses its session SHALL ask for a new sign-in without signing the person out of the others.

#### Scenario: Second server
- **WHEN** someone signed in to their friend's server adds their parents' server
- **THEN** both servers' libraries appear, and neither needs the other

#### Scenario: One server refuses
- **WHEN** one server revokes the device
- **THEN** that server shows "Sign in again" and the content of the other servers stays available

### Requirement: Content from every server
Home SHALL show "Continue watching" from every server, most recent first, and the library shelves of every server. When the person has more than one server, every library SHALL show its server's name next to the library's name, in the navigation and on Home.

#### Scenario: Two movie libraries
- **WHEN** two servers each have a library named "Movies"
- **THEN** the navigation shows "Movies · Claudy" and "Movies · Home"

### Requirement: One page per title
A movie, show, artist or album SHALL open on one page, whichever servers have it. Copies SHALL be matched by provider id. A show's seasons and episodes SHALL be merged by number. When a title or episode has several sources, Play SHALL ask which one to play, listing the server, the library and the version (resolution, HDR, size), with each source's resume position. With one source, Play SHALL start it at once. The page SHALL show the most recent progress across sources. Playing SHALL save progress on the server played from.

#### Scenario: Film on two servers
- **WHEN** a film is on two servers and the person presses Play
- **THEN** they choose "Claudy · Movies · 4K HDR" or "Home · Movies · 1080p", and it plays from the chosen server

#### Scenario: Episode on one server only
- **WHEN** a show is on two servers but episode 5 only on one
- **THEN** the merged season lists episode 5, and Play starts it from that server without asking

### Requirement: Search
A search field in the navigation (also reachable with the remote) SHALL search every server, show one result per title, and say when a title has several sources.

#### Scenario: Same film twice
- **WHEN** the person searches "Big Buck" and the film is on two servers
- **THEN** one result shows, marked "2 sources"

### Requirement: Server administration
A "Servers" entry SHALL appear in the navigation when the person is owner or admin on at least one of their servers, listing those servers by name. Choosing one SHALL open its administration in one frame: the server's name as title, and one row of section links: Overview, Libraries, Matches, Wanted, Calendar, Downloads, Users, Server, Posters and info, Indexers, Quality, Download settings, Subtitles. It SHALL open on the Overview. Administration pages SHALL act only on the chosen server. Item management (match, refresh info, rating) SHALL show only to admins of that item's server.
- **Matches section:** lists the doubtful and unmatched titles, each with its file, its current match, why it's doubtful in plain words, and the best alternative. Each row offers "Looks right", "Use [alternative]" and "Fix…".
- **Fix match:** searches the provider by title (and year) and lists results with posters, so a title is fixed by choosing one. Entering a provider id stays available under Advanced.
- **Title pages** SHALL show admins when a match is doubtful, and why.

#### Scenario: Viewer only
- **WHEN** someone is a plain user on all their servers
- **THEN** there is no "Servers" entry

#### Scenario: Open a server
- **WHEN** an admin chooses the server "mac" under Servers
- **THEN** the page is titled "mac", the Overview section is current, and the settings sections are in the same row of links

#### Scenario: Fix SEVEN from the list
- **WHEN** an admin opens Matches and *SEVEN* is listed with "year differs" and the alternative *Se7en* (1995)
- **THEN** "Use Se7en (1995)" matches it and the row disappears

### Requirement: Player controls
The player SHALL show, Plex-style:
- the title, plus episode or year, with the poster;
- back 10 s, play/pause and forward 30 s;
- a scrubber with elapsed and remaining time and "Ends at";
- one settings panel (audio, subtitles with Find subtitles… and a size, quality), volume and full screen;
- a stream info view (method and reasons, source details, server);
- a pause screen with the title and overview.

The scrubber SHALL show the loaded range and the time under the pointer or focus. Keyboard and remote shortcuts SHALL be:
- play/pause: Space or K;
- back 10 s: ← or J; forward 30 s: → or L (when the controls are hidden on a TV, arrows move focus otherwise);
- volume: ↑ ↓;
- F full screen, M mute, S next subtitle, I info, N next episode;
- Esc closes the open panel, then the player.

Volume and mute SHALL be remembered on the device. Every control SHALL be reachable with a D-pad.

#### Scenario: Remaining time
- **WHEN** a 2-hour film is at 40 minutes
- **THEN** the player shows "0:40:00", "−1:20:00" and the clock time it will end

#### Scenario: Shortcuts
- **WHEN** the person presses → while the controls are hidden
- **THEN** playback jumps 30 seconds forward

### Requirement: Up next and episodes
When playing an episode, the player SHALL list the season's episodes (watched state, progress) and play the one chosen, from the same server when it has it. Thirty seconds before the end, or at the start of the credits when known, it SHALL show "Up next" with the next episode (the next season's first after a finale) and a 10-second countdown, then play it, unless cancelled. When the episode has intro or credits markers, the player SHALL show "Skip intro" while in the intro and "Skip credits" while in the credits. The next episode, from Up next, the end screen or Skip credits, SHALL open with the controls hidden, and its start SHALL NOT bring them up; Skip intro SHALL leave them hidden while the stream settles.

#### Scenario: Binge
- **WHEN** an episode reaches its last 30 seconds and the person does nothing
- **THEN** the next episode starts after the countdown

#### Scenario: Cancel
- **WHEN** the person presses "Cancel" on the Up next card
- **THEN** the episode plays to its end and the player stays on it

#### Scenario: The next episode, quietly
- **WHEN** the person presses the Up next card, or the end screen plays the next episode
- **THEN** it starts playing with the controls hidden

### Requirement: Library view controls
A library page SHALL let the person choose the order (Title, Date added, Release year, Rating, Recently watched), flip it, show only unwatched titles, and pick one genre. The choice SHALL be kept in the page address, so Back and shared links keep it, and SHALL be remembered per library on the device. Every control SHALL work with a D-pad. The title count SHALL say when filters apply, and an empty result SHALL offer to clear them. The grid SHALL take the full length of the list from the start, with placeholders for titles not loaded yet, and SHALL load each page of titles as it comes into view (by scrolling, or by moving focus there with a D-pad), keeping the order, filters and search. A jump bar on the right SHALL list the groups of the current order: for titles, `#` and `A`–`Z`, with letters that have no titles dimmed. Choosing a group SHALL bring its first title into view and focus it, and the bar SHALL show which group is in view. It SHALL work with a D-pad and be hidden on phones.

#### Scenario: Newest first
- **WHEN** a person sorts Movies by Release year
- **THEN** the newest film is first, and flipping the order puts it last

#### Scenario: Coming back
- **WHEN** a person filters to Drama, opens a film and goes back
- **THEN** the library still shows only dramas in the same order

#### Scenario: Scrolling a big library
- **WHEN** a person scrolls past the first 120 titles of a library sorted by rating
- **THEN** the next titles in that order appear without pressing anything

#### Scenario: Jump to a letter
- **WHEN** a person sorted by title chooses "S" in the jump bar
- **THEN** the first title starting with S comes into view and takes focus, loading its page if needed

### Requirement: Pictures of people
A round picture of a person (cast and crew, people pages, user avatars) SHALL show the person's initial whenever their photo is missing, can't be fetched, or fails to load, never an empty or broken image.

#### Scenario: Photo that fails
- **WHEN** a cast member's photo URL answers with an error
- **THEN** their circle shows the first letter of their name

### Requirement: Endless lists
Lists of titles that come in pages SHALL load the next page as the person nears their end: the library grid, Search, Home sections expanded with "Show all", Discover search results and row pages, and a server's Matches. The end of such a list SHALL also offer a "Load more" button, so keyboards and remotes can always reach the next page. While a page loads the list SHALL say so, and a page that fails SHALL show "Try again" rather than stop silently. A list SHALL never load the same page twice at once.

#### Scenario: Scrolling Search
- **WHEN** a search matches more titles than the first page holds and the person scrolls down
- **THEN** the next titles appear below without a click

#### Scenario: A page fails
- **WHEN** the next page can't be loaded
- **THEN** the list says so and offers "Try again", which asks for the same page

### Requirement: Music bar
Music SHALL play in a bar along the bottom of every page rather than in the full-screen player. The bar SHALL show the track's cover, title and album, with previous, play/pause, next, a seek bar with times, volume and close. It SHALL play the queue (see `play-queue`), and keep playing while the person moves between pages. Next to volume it SHALL offer Shuffle, Repeat and the queue panel. It SHALL NOT take focus or keys from the page, and pages SHALL leave room for it at their bottom. Video keeps the full-screen player.

#### Scenario: Keeps playing elsewhere
- **WHEN** a person plays a track and then opens Discover
- **THEN** the track keeps playing in the bar

#### Scenario: Next track
- **WHEN** a track ends and the album has another after it
- **THEN** the bar plays the next one

### Requirement: Album track rows
Each track of an album SHALL be one focusable control showing its number, title and length (nothing when the length is unknown). Before the length, a library track SHALL show its format and bitrate, e.g. "FLAC · 1,411 kbps" or "MP3 · 320 kbps", leaving out whatever is unknown and hidden on narrow screens. Activating it SHALL play the album from that track in the music bar, or pause or resume it when it's the track the bar has. The track the bar has SHALL be marked (`aria-pressed`) and its label SHALL say "Pause" while it plays. The album SHALL offer a Play button that plays it from its first track.

#### Scenario: Pause from the row
- **WHEN** a person activates the row of the track that is playing
- **THEN** it pauses, and activating it again resumes it

#### Scenario: Format and bitrate
- **WHEN** an album's track is a FLAC file probed at 1,411,200 bits per second
- **THEN** its row shows "FLAC · 1,411 kbps" before its length

### Requirement: No pages for songs
Songs SHALL NOT have a page of their own: a song's address SHALL open its album (replacing the address), and a song's tile SHALL open its album.

#### Scenario: Song address
- **WHEN** a person opens `/title/s-<server>-<song id>`
- **THEN** they land on the song's album

### Requirement: No "watched" for music
Artists, albums and songs SHALL NOT offer Mark watched or Mark unwatched, nor show watched marks, unwatched counts or resume progress. A music library SHALL NOT offer the Unwatched filter, and its "Recently watched" sort SHALL read "Recently played". Songs SHALL start from their beginning.

#### Scenario: Album page
- **WHEN** a person opens an album
- **THEN** there is no Mark watched action on it

### Requirement: Item menus
Tiles, album track rows and queue entries SHALL have a menu of what can be done with them. The same actions SHALL also sit behind their "⋯" where one is shown. The menu SHALL open:
- by right-click, at the pointer;
- by a long press of 500 ms, anchored to the item: a finger, or Enter, Space (on buttons) or a remote's OK held;
- with the ContextMenu key or Shift+F10.

A short press SHALL keep the item's own action, run on release, and key auto-repeat SHALL be ignored. A long touch SHALL NOT also open the item, select text or show the system callout. Esc SHALL close the menu and give focus back to the item.

The actions are:
- music and videos: Play, Shuffle (artists and albums), Play next, Add to queue, Go to album / artist;
- films and shows: Play or Resume, Play from the beginning, Mark watched or unwatched, Go to season / show, and Fix match for admins;
- Discover tiles: Open, and Request to add.

#### Scenario: Held OK on a tile
- **WHEN** a person holds Enter on a focused tile for half a second
- **THEN** its menu opens and the tile isn't opened

#### Scenario: Long touch
- **WHEN** a person touches a tile and holds
- **THEN** its menu opens, and lifting the finger doesn't open the tile

### Requirement: One "⋯" per place
A title header, a row or a tile SHALL have at most one "⋯" button. The title header's "More actions" SHALL hold both the queue actions and the admin's info tools. A tile's "⋯" SHALL show on hover only, out of the tab order (keys use the long press or the menu key).

#### Scenario: Album header
- **WHEN** an admin opens an album
- **THEN** its header has exactly one "More actions" button

### Requirement: One look for title pages
A title in a library and a title on Discover that no server has SHALL use the same building blocks:
- the header: cover, title, facts, scores, overview, the main buttons and one "More actions"; the overview shows two lines and, when it is longer, "more" at the end of the second line, which opens the rest ("less" closes it), in every app (Apple TV included) except on phones, which show it whole;
- an album's tracks: rows that play or pause from the row, with a length and one "⋯";
- an artist's albums as tiles;
- episodes as rows (with season pills when there are several seasons);
- the cast as a row of portraits.

A Discover track without a preview SHALL be shown dimmed and disabled, marked "No preview".

#### Scenario: Same album rows
- **WHEN** a person opens an album in a library and an album on Discover
- **THEN** both list their tracks as single row controls with a length and one "⋯"

### Requirement: Sliders with a D-pad
On a TV (the 10-foot interface), a slider (seek bar, volume) reached with Tab or the arrow keys SHALL only be focused: every arrow SHALL move focus to the next control in that direction, and never change its value. OK/Enter, or a click or press on it, SHALL start adjusting it: Left and Right then change its value, and its handle SHALL look different (larger, with a solid ring). OK/Enter again, Back/Escape, Up or Down SHALL stop adjusting, focus staying on the slider (Up and Down then move focus on); Back/Escape SHALL do nothing else (it neither closes the player nor goes back a page). Leaving the slider SHALL stop adjusting. Each slider SHALL tell screen readers to press OK to change it. With a keyboard (not a TV), a focused slider SHALL take Left and Right at once to change its value, as sliders do, and Up and Down SHALL move focus on; OK and Back/Escape are not its business there.

#### Scenario: Past the seek bar
- **WHEN** a person on a TV moving with the arrow keys reaches the music bar's seek bar and presses Right
- **THEN** the Queue button has focus and the track's position is unchanged

#### Scenario: Seek with a remote
- **WHEN** a person on a TV presses OK on the focused seek bar, then Left
- **THEN** the track seeks back

#### Scenario: Done seeking
- **WHEN** a person adjusting the seek bar presses Back
- **THEN** they stop adjusting, focus stays on the seek bar, and the player stays open

#### Scenario: Seek with a keyboard
- **WHEN** a person on a computer focuses the seek bar and presses Right
- **THEN** the track seeks forward and focus stays on the seek bar

### Requirement: Sidebar settings from the sidebar
The sidebar SHALL show, at the end of the logo's row, an icon button named "Customize the sidebar". The sidebar's settings (what shows, and in which order) SHALL always open in one dialog over the current page, without navigating: from that icon, from the person menu's "Customize the sidebar", from the link in Home's settings, and from the Sidebar card in Settings → Appearance. Closing the dialog SHALL put the focus back on what opened it.

#### Scenario: Opening it with the keys
- **WHEN** a person focuses the icon, presses Enter, then Escape
- **THEN** the dialog opens with the sidebar's entries, closes, and the focus is on the icon again, on the same page

#### Scenario: From the person menu or Appearance
- **WHEN** a person chooses "Customize the sidebar" in the person menu, or the Sidebar card in Settings → Appearance
- **THEN** the same dialog opens over the page they are on

### Requirement: Video player skip bubble
In the video player, ⟲ 10 and ⟳ 30 (the buttons, the arrow keys, J and L, the command palette and the system's media controls) SHALL show a bubble: "−10 s" in the left third or "+30 s" in the right third, with the time it lands on under it, adding up skips in the same direction made within 800 ms. With the controls hidden, a skip SHALL NOT show them. The system's "seek forward" without an offset SHALL move 30 seconds, "seek backward" 10.

#### Scenario: Skipping with the controls hidden
- **WHEN** the controls are hidden and the person presses Right twice quickly
- **THEN** a bubble on the right reads "+60 s" with the target time, the controls stay hidden, and the video plays 60 seconds further

### Requirement: TV mode OK with hidden controls
In TV mode, OK with the video player's controls hidden SHALL play or pause and show the controls, whatever hidden control kept focus; on Skip or Up next it SHALL press that button.

#### Scenario: Pausing from hidden controls
- **WHEN** the controls hid while the focus was on Forward 30 seconds and the person presses OK
- **THEN** the video pauses and the controls show, without skipping

### Requirement: Full-screen player gestures
On touch screens, the full-screen music player SHALL follow the finger: a drag down from its top row, cover or title SHALL move the player with the finger and close it when released past a quarter of the screen or with a downward flick, otherwise spring back; a sideways drag on the cover SHALL move it with the finger, revealing the next or previous song's cover, and play that song when released past a quarter of the cover or with a flick, otherwise snap back. With no song in that direction, the cover SHALL resist. A drag SHALL commit to one axis after a few pixels. Under reduced motion, releases SHALL settle without sliding. Every gesture SHALL keep its button, and the player SHALL stay usable by keyboard and D-pad.

#### Scenario: Dragging down past the threshold
- **WHEN** someone drags the player down by more than a quarter of the screen and lets go
- **THEN** it closes and the page under it shows

#### Scenario: A short drag down
- **WHEN** someone drags the player down a little and lets go slowly
- **THEN** it springs back and stays open

#### Scenario: Dragging the cover sideways
- **WHEN** someone drags the cover to the left past a quarter of its width and lets go
- **THEN** the next song's cover slides in and the next song plays

#### Scenario: A short sideways drag
- **WHEN** someone drags the cover a little to the side and lets go slowly
- **THEN** the cover snaps back and the same song plays on

### Requirement: Full-screen player lyrics and landscape
While its lyrics are open, the full-screen music player SHALL show them in place of the cover, in a square of the cover's size: long lyrics scroll inside it, and a message ("Looking for lyrics…", "No lyrics found for this song.") is centred in it. On a phone held sideways, it SHALL show the cover beside the names and controls, all within the screen and clear of its safe areas.

#### Scenario: Lyrics open
- **WHEN** someone opens the lyrics in the full-screen player
- **THEN** the cover hides and the lyrics take its place and its size, and nothing around them moves

#### Scenario: No lyrics found
- **WHEN** the lyrics are open and the song has none
- **THEN** "No lyrics found for this song." shows in the middle of a square of the cover's size

#### Scenario: A phone held sideways
- **WHEN** the full-screen player shows on a phone in landscape
- **THEN** the cover is on the left, the names and controls on the right, and nothing is cut off or overlaps

### Requirement: Save buttons show their progress
Every button that saves settings SHALL read "Saving…" with a spinner while the save runs, then "Saved" with a check for 2 seconds, then its own label again. A failed save SHALL return the button to its label at once, with the page's error shown as before. While saving, the button SHALL ignore presses without losing the keyboard or remote focus, SHALL keep its width, and SHALL tell screen readers its state. These forms SHALL NOT also show a success toast.

#### Scenario: Download settings saved
- **WHEN** an admin presses Save in Download settings
- **THEN** the button reads "Saving…", then "Saved" while keeping the focus, then "Save" again

#### Scenario: A save fails
- **WHEN** a save is refused
- **THEN** the button reads its label again at once, and the page shows the error

### Requirement: Import media dialog
In the desktop app and in a browser on a computer, admins SHALL be able to open "Import media" from a server's Libraries page, a library's card, a library's page, or by dropping videos or music on the window. The upload SHALL start as soon as the files are chosen and go on with the dialog closed, with its progress shown in a pill that reopens it. Fields SHALL be filled in from the file names, or from an album's tags. Everything SHALL be usable from the keyboard.

#### Scenario: Several movies at once
- **WHEN** an admin chooses three videos for a movie library
- **THEN** the dialog asks what each is, one after the other, while they upload

#### Scenario: The window is closed during an upload
- **WHEN** a person closes the window while a file is uploading
- **THEN** they are asked first

#### Scenario: No TMDB key
- **WHEN** the server has no TMDB key
- **THEN** the dialog links to where it is set, and movies can still be described by hand

### Requirement: Blurred picture while artwork loads
Every app SHALL draw a picture's ThumbHash in its place, at its size, until the picture has loaded, then show the picture alone. Without a hash, or when the picture fails, what is behind it SHALL show as before. Changing from one backdrop to the next SHALL keep the one shown until the next has loaded.

#### Scenario: A slow connection
- **WHEN** a library opens and its posters haven't arrived
- **THEN** each tile shows a blurred version of its poster, replaced by the poster once loaded

#### Scenario: A picture that fails
- **WHEN** a poster can't be loaded
- **THEN** the blur goes and the tile's own background shows

### Requirement: Blurs don't slow the page
Making the blurs SHALL hold no frame for more than a few milliseconds, whatever the number of pictures. None SHALL be made for a picture far from the screen, or one that has loaded first.

#### Scenario: A large grid on a slow TV
- **WHEN** a page with dozens of posters opens
- **THEN** their blurs are made a few per frame, in the page's order, and the page keeps answering keys

### Requirement: Full-screen player song transitions
When the song changes in the open full-screen music player and its cover differs, the cover SHALL slide out about 20 px while fading out and the new one SHALL slide in about 20 px while fading in, following the queue's direction: going forward (Next, a song's end, a later song picked) the old one leaves to the left and the new one comes from the right; going back, the opposite. Once the new one has loaded, the blurred cover behind SHALL slide about 100 px the same way while cross-fading, and SHALL cover the whole window throughout, with no edge showing; the artwork's colours SHALL ease over the same time. A cover brought in by a drag SHALL NOT slide again; the blurred cover behind still SHALL. Under reduced motion everything SHALL change at once.

#### Scenario: Next
- **WHEN** someone presses Next and the next song has another cover
- **THEN** the cover leaves to the left as the new one comes in from the right, both fading, the background slides and cross-fades the same way, and the colours ease

#### Scenario: Previous
- **WHEN** someone presses Previous and that song has another cover
- **THEN** the cover leaves to the right as the new one comes in from the left

#### Scenario: Next from the last song with Repeat all
- **WHEN** Next wraps from the last song to the first
- **THEN** the covers move as for any Next

#### Scenario: Same album
- **WHEN** the next song has the same cover
- **THEN** the cover and the background stay still

#### Scenario: The background covers the window
- **WHEN** the background slides, on a phone or a wide window
- **THEN** no edge of it shows

### Requirement: Full-screen player without a cover
When the playing music has no cover of its own (no picture, the cover the server draws, or a picture that fails to load), the full-screen player SHALL show a logo bouncing in the cover's place, touching the sides of its square without leaving it, over smoke, and SHALL take the colours of the logo shown for its background, smoke, lights and controls, readable whatever they are: a logo without colour gives neutral ones. The logo SHALL be the server's own when it has one, in its own shape, else Lithium's. The square SHALL have no ground and no border of its own, so that the smoke shows through. When the logo touches a side, a soft light SHALL leave the exact point touched through the smoke, in the direction the logo was going, and fade; a corner SHALL send a larger one. The logo and the smoke SHALL move only while the music plays, and SHALL go on from one such song to the next. Under reduced motion they SHALL be still, the logo in the middle. Tiles, lists and the music bar SHALL keep the drawn cover.

#### Scenario: Playing and pausing
- **WHEN** a song without a cover plays in the full-screen player, then is paused
- **THEN** the logo bounces and the smoke drifts, then both stop where they are

#### Scenario: A picture that can't be loaded
- **WHEN** the song has a cover but its picture fails to load
- **THEN** the bouncing logo takes its place

#### Scenario: The next song has a cover
- **WHEN** the next song has a cover
- **THEN** its cover, blurred background and colours replace the logo and the smoke

#### Scenario: Reduced motion
- **WHEN** the device asks for reduced motion
- **THEN** the logo rests in the middle of its square and nothing moves

### Requirement: Player logo setting
Settings → Server SHALL let admins replace the logo that bounces in the full-screen player by a JPEG, PNG or WebP picture, with a preview, and go back to Lithium's. A refused file SHALL say why.

#### Scenario: A logo of one's own
- **WHEN** an admin picks a picture under Player logo
- **THEN** the button shows it is being sent, the preview shows it, and it bounces in the full-screen player for everyone on that server

#### Scenario: The logo's colours
- **WHEN** the server's own logo is green and music without a cover plays
- **THEN** the smoke, the lights and the accent are green, on a dark green ground

#### Scenario: Back to Lithium's
- **WHEN** an admin presses "Use Lithium’s"
- **THEN** the Lithium logo bounces again

### Requirement: Full-screen player animation choice
The full-screen music player SHALL offer, at the bottom left of the cover, a choice of what shows there: "Covers" (the default) or "DVD-like logo". It SHALL show when "React to the music" does: on hover or focus, and always on a touch screen. With "Covers", covers show, and the bouncing logo takes the place of a missing one. With "DVD-like logo", the bouncing logo, its smoke and its colours SHALL show for every song. Each animation SHALL have its own options, shown at the bottom right of the cover only while it is the one on screen. Both have "React to the music", one choice for the two, off by default: the covers pulse with the bass, and the logo, going the same way, touches a side at the bass drums, quick ones included, and at the snares that aren't in a quick run (0.28 s or less from another drum), not at bass guitar notes: from each side it goes to the next in exactly the time between two drums, however far it is, leaving slowly and gathering speed until it hits; how fast is settled as it leaves a side, never on the way. As a song starts it SHALL move at once, at its own speed until the side before the first drum when there is time for it. The light SHALL leave the side at the speed the logo hit it and slow down as it fades; the faster the logo, the brighter and more sudden it SHALL be; it SHALL also be brighter and longer the harder the drum hits, against the song's other drums of its kind, and larger and brighter for a snare than for a bass drum; at most three full lights a second SHALL show, the snares' first, then the hardest hits', and the drums between SHALL have a soft, short one. The drums SHALL be read from the song on the device, with no analysis on the server, and in the web player those of the next song while the one before plays, so its first drums count too; where the song can't be read whole (a live station, over 10 minutes), they are learned as it plays. Off, or in a break without drums, the logo SHALL go at its own constant speed. The choice SHALL apply at once and be remembered on that device.

#### Scenario: Always the logo
- **WHEN** someone picks "DVD-like logo" while a song with a cover plays
- **THEN** the bouncing logo replaces the cover at once, and still does for the next songs and after the app restarts

#### Scenario: Each its options
- **WHEN** "React to the music" is on and a song with a steady beat plays with the bouncing logo
- **THEN** within about 3 seconds the logo touches a side at every bass drum; turned off, it goes at its own speed again

#### Scenario: Keyboard and remote
- **WHEN** someone moves focus to the choice with the keyboard or a remote
- **THEN** it shows, and Enter or OK opens it
