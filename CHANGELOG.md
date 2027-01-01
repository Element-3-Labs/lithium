# Changelog

What changed in each release of Lithium, for the people who use it. A release's notes on GitHub, and in the apps' update prompt, are its section here.

## 0.10.0 — 2027-01-01

The full-screen music player becomes a place to be: drive through a neon city on the beat, fly over a sea of light, or put the record on. Pick one at the bottom left of the cover, in the browser and in the desktop and iPhone apps. "Vinyl" is on the Apple TV too.

### Music
- **Night drive:** a car on an endless neon road, in the album's colors, changes lane right on the drums to avoid what comes. It jumps where the song is strong, slows down in calm parts, and rolls to a stop when you pause. It needs a device that can draw 3D.
- **Waves:** fly over a dark sea of dots behind the cover. The bass raises waves, the snare lights them up, and quick songs fly faster than calm ones.
- **Vinyl:** the cover becomes the label of a record that fills the screen and turns as it plays. Pause, and you hear the song slow down with it; play, and it gathers speed again. On an iPhone or an Apple TV, a song the server converts pauses at once.
- **Just the scene:** with "Night drive" or "Waves", a button at the bottom right hides the cover, the title and every control. The same button brings them back.
- **The seekbar glides to the next song:** it eases to its new place instead of jumping back to the start, on the Apple TV too.
- **More alive from the start:** "Glow", and the caged logo's reaction to the drums, are now on by default. If you had already set "Glow", your choice stays.
- **More room for the cover on phones:** its options hide until you tap, and the "Audio spectrum" player sits lower.

## 0.9.16 — 2026-12-31

The full-screen music player gets three new looks. Pick one at the bottom left of the cover, in the browser, the desktop and iPhone apps, and on the Apple TV.

### Music
- **Audio spectrum:** the seekbar moves to the middle of the screen and its line runs to the edge, bending with the music in the song's color. Turn on "Glow" and it crackles like an electric current.
- **The queue in the cover's place:** the playing song is large, with the next ones under it, and the list slides along as the music plays. Press any song to jump to it.
- **A caged logo when there's no cover:** songs without a cover show the Lithium logo over slow smoke. With "React to the music" on, the drums throw it at the walls, with flashes of light as strong as the song is there. You can choose it for every song.
- **Your own logo in the player:** an admin can add one in Settings → Server → Player logo, and everyone who plays music from the server sees it.
- **The queue opens at the playing song:** the two before it stay in sight above.

### Fixed
- **Steadier changes of song:** in the full-screen player, a cover slides in only once its picture is there, and the player no longer disappears while a song's details load. Pause works while a song loads.
- **A tap right after a swipe counts:** in the full-screen player, buttons pressed just after skipping with a swipe did nothing.
- **Fix match keeps the keyboard:** what you typed could go to the page behind the dialog when it was opened right after choosing a library in Matches.
- **The next song is ready in time after a restart:** when Lithium reopened with your last queue, the song after the first one wasn't prepared ahead.

## 0.9.15 — 2026-12-28

### Music
- **Covers follow the way you skip:** on the full-screen player, Next slides the cover out to the left as the new one comes in from the right, and Previous does the opposite. The blurred background drifts along, and the album's colors ease from one to the next. On the Apple TV too.

### Pictures
- **No more empty boxes while pictures load:** posters and backdrops show a blurred copy of themselves until the picture is there, in every app.

### Fixed
- **Music no longer turns silent after a long break:** in the Mac app, with the equalizer, volume leveling or "React to the music" on, songs could play without a sound once the window had been hidden and paused for a while, until Lithium was restarted.
- **A job paused as its turn passed can be resumed:** in Server → Jobs, it could stay on "waiting" with no Resume button, and never go on.

## 0.9.14 — 2026-12-28

### Fixed
- **A click no longer marks your music as paused:** on a Mac, clicking in Lithium while a song played could make Control Center and Bluetooth speakers believe it was paused, until the next song.
- **Notes work over the full-screen player:** a click on "Install and restart", or on any note's button, went through to the player or the dialog behind it, and nothing happened.
- **"Install and restart" answers at once:** the button in the desktop app's update note spins from the click until the download's progress shows.
- **A black launch screen on the Apple TV:** it matches the animated logo that follows, with no change of color between the two.
- **Pause stops matching at the next title:** in Server → Jobs, pausing or canceling "Matching titles" could let up to 50 more titles through first, so a short run ended as if you hadn't pressed it.

## 0.9.13 — 2026-12-28

Playback, start to end: this release is about films that play without a stop.

### Player
- **No more spinner a few minutes into a film on the Apple TV:** Apple's player stopped loading a film for good when it had started before the server finished preparing it, then ran dry minutes later. Films now play to their end, however long the pauses. The iPhone app has the same fix.
- **Shorter waits when something does go wrong:** when the player stops although the next minutes are already on the device, the film goes on within seconds instead of 15. Files the system deleted to make room are loaded again.
- **No more frozen picture on the Apple TV:** a skip could leave the film on a still picture, with no spinner and no way on. The app now notices, and the film plays from where you skipped to.
- **Leave the app and come back:** on the Apple TV and the iPhone, Play goes on where you were. It could do nothing until the player was closed.
- **Skips stay in the stream:** on Apple devices, skipping in a film the server has finished converting no longer opens it again.
- **Subtitles come at once:** the first lines show without waiting for the whole file to be read, and the next episode's are ready before it starts.
- **On a slow connection, the film stays where it was:** in a browser and the desktop app, a stream opened again could jump ahead by a minute or more. The player goes straight to a quality the connection carries, and a new lowest step, 0.5 Mb/s, plays on a 1 Mb/s line.
- **A film that can't start isn't opened again and again:** each try waits a little longer. On Android TV, a lost connection opens the film again instead of showing an error.

### Server
- **Updates wait for whoever is watching:** About says who, and an admin can still choose "Update now". A film already converted plays on through a restart.
- **A NAS that drops off for a moment no longer ends the film early:** the server waits for it, up to 3 minutes, and goes on from the same spot.

### Fixed
- **The heart always counts:** pressed right after a page opened, it could do nothing.

## 0.9.12 — 2026-12-27

### Downloads
- **Plex stays up to date:** running Plex next to Lithium? Each download's folder is rescanned in Plex as soon as it's in your library, so new titles show up there within seconds. On by default; turn it off on the Plex card in Server → Settings → Connections.

### Fixed
- **Play always plays:** in the iPhone app, pressing Play could do nothing when the phone's offline storage didn't open. The song now starts within 2 seconds, from the server.
- **QR codes on the Apple TV:** on About, the codes below Share can be reached with the remote, and the page scrolls down to them.

## 0.9.11 — 2026-12-26

### Library
- **Import media from your computer:** owners and admins upload files into a movie, show, music or home video library, from the desktop app or a browser. Each title is matched, joins its show or album, or is described by hand with a poster. Uploads go on after a cut or a reload, even with the dialog closed.
- **Move titles between libraries:** admins move a film, a show or an album to another library of its kind (Movies → Kids), from its menu, its page or the selection bar, files and all. It stays watched and in your playlists.

### Player
- **Music plays on with the iPhone locked:** music no longer stops on iPhone and iPad when you leave the app or the screen locks: albums and playlists play on, song after song. The lock screen and Control Center always show the song that plays, and their buttons act at once.
- **The cover that reacts to the music:** in the full player, "React to the music" makes the cover move with the bass, on the web, the desktop app, the iPhone and the Apple TV.
- **Steadier playback on TVs and phones:** the Apple TV and iPhone apps load a film up to 10 minutes ahead, and the Android TV app holds more of it, so a dip in the network no longer shows a spinner.

### Server
- **Logs kept 14 days:** the server keeps each day's log on disk, and the Logs page reads a past day. When a player has to wait, the log says which file, where, and how much was loaded ahead.

### Apps
- **Android 17 asks before Lithium reaches devices at home:** Lithium asks once, the first time it looks for servers on your network or reaches one at a home address, and says why first. Refused, it shows why a server at home can't be reached, with "Allow local network". Servers on the internet never need it.
- **The Android and Fire TV apps need Android 8.0 or later** (Fire OS 7 or later); **the iPhone and iPad app, iOS 16 or later.** Older devices keep the last version they have.
- **Readable status bar on Android phones:** its icons stay light over Lithium's dark screens.

### Fixed
- **Notes and update messages keep their look in the desktop app:** they no longer show as bare text at the end of the page.
- **Notes in a narrow window** clear the phone's status bar and the Mac app's window buttons.
- **Security updates** of the server's and the apps' dependencies.

## 0.9.10 — 2026-12-23

### Player
- **No more "Reconnecting…" near the end of an episode on Apple TV:** the player no longer drops a stream that's playing fine because it has already loaded the rest of the episode.
- **"Reconnecting…" only when the server is really gone:** one slow answer from the server shows the spinner alone; the message comes once it hasn't answered for 5 seconds.
- **The next episode starts with the controls hidden**, from Up next, the end screen or Skip credits, and Skip intro keeps them hidden while the picture settles.

## 0.9.9 — 2026-12-22

### Home
- **Continue watching keeps your shows between episodes:** finish S01E03 and the show stays there, "Next: S01E04", opening the show page with Play S1 · E4.
- **Every row's "Show all" opens its own page** with the whole list, instead of unfolding the row.
- **Albums name their artist** under their title, with the year.
- **The playlists on Home come last**, below Rediscover.

### Player
- **The next episode, one click away:** when an episode ends, the player shows the next one, ready to play (it starts on its own after 10 seconds).
- **Change the crossfades from the queue:** a Crossfade button sets the song and video crossfades where you're listening.
- **A queue video you close plays on**, small in the music bar.
- **Paused when the computer wakes up**, instead of playing again on its own.
- **Skip intro and Skip credits** leave the controls hidden.

### Search and requests
- **Music search finds artists first**, and asks MusicBrainz through your server.
- **When MusicBrainz or TMDB doesn't answer**, the search says so, with Try again.
- **Requests show when they were made**, date and time.
- **Wanted has a search** that filters the list as you type.

### TV and keyboard
- **Holding Down in the sidebar** jumps to the playlists, then the profile menu.

### Fixed
- **No more "Reconnecting…" when nothing is wrong:** a film with plenty loaded ahead plays on (the Apple TV reopened it), and "Reconnecting…" shows only once the server hasn't answered for 5 seconds.
- **A long queue scrolls to its end**: every entry can be reached.
- **A new show TVmaze doesn't list yet** opens from TMDB instead of saying it may have been removed.

## 0.9.8 — 2026-12-22

### Discover
- **Each title's rating on its tile**, in the rows and on a row's own page.
- **A minimum rating** (★ 6+, 7+, 8+) for movies and shows, kept on the device.

### Streaming
- **The short way at home:** at home, the apps reach your server over your network instead of out to the internet and back, on their own, and go back to its public address when you leave. If Lithium can't find the address itself (in Docker, for example), set it in Server → Name and access → At home.
- **A stream that stops loading opens again** where it was, before its buffer runs out, instead of showing "Reconnecting".
- **Crossfade between videos:** music clips played one after another never fall silent. Over the last seconds of a clip its sound fades into the next one's, and the picture switches at its end (Settings → Playback; on computers, browsers and Apple TV).

### Sharing
- **Links to any page:** "Copy link" on titles, people, playlists and collections gives a link that opens in the Lithium app, or in the browser. TVs show it as a QR code.

### Watch history
- **Import your own Plex:** each person signs in with Plex and brings over their watched state, play history, playlists and ratings, to their account only, and kept in step hourly until they disconnect. Titles in libraries they can't see stay out.

### Requests
- **Ask for an artist:** once accepted, the artist is followed for all their albums or only new ones.

### Home
- **An empty row shows an empty shelf**, with the way to widen it.

### Apple TV
- **The video player's bar floats**, like the web's, and a universal remote's Play/Pause works.
- **Videos played from the queue** (Play, Shuffle) go on one after another.

### Fixed
- **Casting through a domain** (a server behind a proxy) uses the server's own port on the home network.
- **One notice per new episode**, named by its number ("1 new Friends episode, S03E10"), instead of a second "New episode" when its file is replaced.
- **Now playing lists a person once per device.**
- **A page opened by its address** no longer gets another page's scroll or focus (Discover's endless list kept loading).

## 0.9.7 — 2026-12-20

### Music
- **What you add plays first:** "Add to queue" now puts a track after your other additions and before the tracks Lithium picked on its own (the rest of the album, the artist or the radio), instead of at the very end. "Play next" is unchanged. The queue shows your additions under "Next in queue", then "Then, from …". On Apple TV too.
- **CarPlay** on iPhone.

### Downloads
- **Release rules are edited in a dialog**, each rule explained.

### Phones
- **Smaller cards in the side-scrolling rows**, so about three show and the third one, cut by the edge, says the row scrolls.

### Desktop
- **Install and restart** shows it's working until the app restarts.

### Navigation
- **Back still knows where you were after a reload:** each page comes back scrolled where you left it, and keys or the remote land on the title you opened.

### Backups
- **Restoring from a file shows the upload's percent**, for backups of several GB.

### Fixed
- **Old videos with MP3 sound** (AVI files) no longer stop loading in the browser and desktop app, for example when you skip through a shuffled video library.
- **"Matching titles" no longer goes missing from Activity** when a scan ends at the wrong moment.
- **Subtitles converted for streaming no longer pile up:** those of removed or replaced files are deleted when the server starts.
- **The calendar's cache stays small**, however many days and filters are looked at.

## 0.9.6 — 2026-12-19

### Downloads
- **Release rules, much finer:**
  - a minimum and maximum size for a movie, an episode (a season pack is judged per episode) and an album, each optional;
  - a **confidence score** on every release found: how sure Lithium is that it's the right title (title and year, size against the runtime, the season and episode). Automatic grabs need a minimum confidence, 70 by default;
  - wait a few hours for a better release, skip releases older than a number of days;
  - required words, preferred and blocked release groups, blocked codecs and HDR formats;
  - an indexer's priority breaks ties between equal releases.

  A release is grabbed on its own only when every rule passes, and the releases list says which one doesn't.

### Wanted
- **Clear statuses:** "Looking for a release", "Downloading 42%", "Stalled at 42%, no peers", "Downloaded, adding to Films", "Couldn't add to Films" (with **Retry**) or "In Films". A finished download not yet in its library no longer reads "Downloading".
- **Ratings** from IMDb, Rotten Tomatoes, Metacritic and TMDB on each wanted title.

### Search
- **Filter by kind, decade and streaming service**, and find albums and songs by their own titles. A song plays from the results. On Apple TV too.

### Settings
- **Save buttons say "Saving…" then "Saved"**, everywhere in the settings.

### Fixed
- **A download removed before it finished can be found again** by Wanted. Only a finished or replaced release is never grabbed again.

## 0.9.5 — 2026-12-19

### Server
- **Anonymous usage count:** once a day, your server tells lithium.stream its version, its system and how many TVs, phones, computers and browsers used it, so we know how many Lithium servers run. Nothing identifies the server or the people who use it, and the apps send nothing. See exactly what's sent, or turn it off, in Server settings → **Usage count**.

### Fixed
- **Windows and sheets on phones** stay clear of the status bar and the home indicator, so their close button can always be reached.
- **A finished download names the library its files are in**, even when the scan put them in another library than planned.

## 0.9.4 — 2026-12-19

### Assistant and agents
- **The assistant runs your server (admins):** ask "pause everything from that tracker", "approve Anna's requests" or "give Tom access to Kids" and it does it, as you. Anything that deletes, and every change to settings and users, shows a card with the exact change and waits for **Apply**. In Server settings → AI models, a switch per group says what it may touch.
- **Connect Claude Code, Codex, Claude Desktop, claude.ai, Cursor or VS Code with a sign-in:** give it your server's address, sign in in the browser, and choose who it acts as (you or a profile), what it may do and for how long. Settings → Agents & API shows each setup to copy, and each connection, to revoke.

### Downloads
- **Select several downloads** to pause, resume, check, remove or delete them at once.
- **More tools:**
  - start now, or move a download to the top or bottom of the queue;
  - speed and sharing per download;
  - find another release, ask for peers, copy the magnet;
  - filter by indexer and library, choose a library for several at once, and see totals;
  - keyboard shortcuts, and the view you left is kept.
- **Each download names the indexer it came from**, and **sharing can be set per tracker**: ready choices or your own, leaving the list when done, an upload cap.
- **The downloads folder stays clean:** it keeps only what still downloads or shares. **Remove completed** deletes their files there, never what's in your libraries, and leftover files can be cleaned up.
- **Indexers by media type:** choose what each indexer is used for, and which indexers each library uses.

### Library
- **One show, one artist:** a show named two ways ("Bluey" and "Bluey (2018)", "Saison 1" folders) and an artist tagged two ways ("Céline Dion" and "Celine Dion", "The Fugees" and "Fugees", "feat." guests) are now one. Duplicates you already have merge at the next scan, with their watch history.
- **Wanted music by artist:** each with their picture; open one for their albums and monitoring.
- **Continue watching** keeps only what you really started, and an episode counts as watched at the credits.
- **"Downloaded" notifications** name the episodes, one notice per show.

### Fixed
- **Pause** and **Pause all** work on every download, including those waiting their turn.

## 0.9.3 — 2026-12-18

### Server
- **Update your server from About:** owners and admins get **Check for server updates**, and **Update server** when a newer Lithium is out. A server installed from Lithium's download puts in the new version itself, only if Lithium signed it, keeps the old files aside and starts again; the Lithium Server app installs it within a minute. A server inside the desktop app updates with the app, and a Docker server tells you to pull the new image. One-click updates work from this version on.

### Library
- **Select several items and act on them all:** a **Select** button on library pages, search results, an artist's albums and a show's seasons (or Ctrl/Cmd-click a tile, Shift for a range). The bar offers what fits every item: play, queue, playlists, Favorites, Later, watched marks, Monitor, Keep offline, Refresh metadata and Fix match.
- **Monitor from an item's menu:** admins get Monitor / Unmonitor in the menu of a movie, show, album or artist, on the web and Apple TV.

### Wanted
- **Add an artist:** on Wanted's Music tab, follow an artist or a band you don't have yet, found on MusicBrainz: all their albums, or only new ones from now on.

### Fixed
- Resetting a title's age rating shows it reset at once, before the provider's rating comes back.

## 0.9.2 — 2026-12-18

### Home
- **Coming this week, from everywhere or only your libraries:** an **Only my libraries** switch on the row (on by default, remembered on each device; kids' profiles keep their libraries). Off, it lists everything coming out this week, like the Calendar. Each tile marks its day: Today, Tomorrow, then the weekday. On the web and Apple TV.

### Jobs
- **Job pills say how long is left**, during an AI match run too, and for a model download or an optimized version. The Jobs page and the Lithium Server app show the same time.

### Desktop app
- **Install and restart on the About page:** when Check for updates finds a newer Lithium, the About page offers to install it, besides the note.

### Notifications
- **One notification for a title that arrives in parts:** new titles are announced once their library has been quiet for 10 minutes (6 hours at most), so a show downloaded in several parts is announced once.

### Fixed
- **Unlink** a linked server, and **Remove** a profile, work in the desktop app: they ask in the app's own dialog.
- Sites are searched more gently: one request at a time, spaced as their definition asks. After a site asks Lithium to slow down, the server's own searches wait until its rest is over, even across a restart; yours still go through.

## 0.9.1 — 2026-12-17

### Linked servers
- **Download from a friend's server:** on a film, show, season, episode, artist, album or song they have and you don't, admins get a **Download to** your server button. Only what you lack comes, named and filed like your other downloads, with its subtitles, lyrics and cover. It keeps its place in your playlists, and stays if you unlink.
- **Each server decides:** a switch per link, "They can download files to their server", is off until its admin turns it on. Both servers need this version.
- **Follow it in Downloads**, beside the torrents: pause, retry or cancel. If the other server goes off, the download goes on where it stopped.

### Settings
- **Several sources of site definitions:** add, change and remove them in Indexers. The one you had stays, with the sites added from it.
- **Requests** is right under Wanted in a server's settings.
- **Delete my account**, in Settings → Account.
- **The assistant asks first:** before anything is sent to an AI model outside your server, you are asked, and you can change your mind.

### Fixed
- On iPhone, music plays on with the app out of sight or the phone locked (with the next iPhone build).
- A click outside the open list of sites reaches its button.
- A rating, a match or details changed while a title's page was reloading show at once.
- In Discover and the Calendar, an album's page no longer waits over a minute when MusicBrainz is busy: it shows without its tracks, or offers **Try again**.

## 0.9.0 — 2026-12-16

### Settings and the server
- **Settings in one list on the left:** your settings and each server's are a single list in groups that open and close, walked with the arrow keys or a remote. Each device remembers what you left open.
- **Turn background jobs off for good:** sonic analysis, intros and credits, measuring loudness, reading files and optimized versions each have a switch on the server's Jobs page. Off stays off after a restart, and what was already made is kept.
- **A Jobs tab in the Lithium Server app:** what is running, with the same switches.

### Linked servers
- **Sharing goes both ways:** one code links two servers, and each admin picks the libraries the other sees, how many streams at once and their quality. Links you already have go both ways once both servers are updated; nothing new is shared until you pick it.
- **Share your music too:** music libraries can be shared over a link, in both directions. Their artists, albums and songs join your library, in search, playlists, radios and your music apps, and each song plays from its own server. An album you both have shows once, and your own files play first. Both servers need this version.
- **One list of linked servers:** what each shares with you and where it shows, and what you share with it. Home tells you when a shared library doesn't show anywhere yet. Unlinking ends both ways.
- **Posters arrive on their own:** linking a server copies its info and posters as a job you can follow, pause or cancel, with how many are left and how long it takes.
- **No TMDB key needed** for movies that are on both servers: they take the linked server's info until you add a key.

### Music
- **The equalizer works on iPhone and iPad**, for songs streamed from your server.
- **More on Android Auto's player:** Shuffle, Repeat, Favorites, Up Next, the playing artist's albums, and the equalizer on or off.
- The lock screen no longer shows playing music as paused.

### On phones
- Playlists and titles have one row of buttons, three at most, with the rest under "⋯".
- Song titles in playlists keep their room: the Offline, Stream and Watched marks are icons.

### Fixed
- The animated logo no longer flashes black at launch, and it also plays on an iPhone in Low Power Mode.
- A quality upgrade never deletes your own file, two downloads added at once both run, and an episode checked alone is searched.
- Files named after another video stay with it, and a poster or NFO you edit or remove in place is seen.
- The assistant knows what is on screen, who is in the household and which downloads failed, and never names a title above a child's age limit.
- A revoked access token stops receiving live events at once.
- A server you turned off in an app is sent nothing.
- A connection lost while opening the player no longer leaves it broken.
- Escape closes the player while the next video loads.
- No crash when Google Cast can't load.
- The sidebar's logo no longer takes the focus; a click still opens Home.

## 0.8.0 — 2026-12-15

### Ask Lithium
- **The assistant** sits in the corner of every app, Apple TV included. Say or type what you want ("a horror movie for tonight", "Muse's albums", "the best rated films") and the answer comes as Lithium's own tiles, with buttons to play, queue, save a playlist or request a title. Nothing happens until you press.
- **Previously on…** before you go back to a show, with no spoilers past your episode, and **translated subtitles** when a film has none in your language.
- **Your own AI models:** admins connect Claude, OpenAI, Gemini, Mistral or a model on your network, choose per person who may use them, and each person can add their own. Or the server **downloads a model and runs it itself**, sized to its memory: nothing to install, nothing leaves home.
- The apps never read answers aloud.

### Watching
- **Watch together:** friends play a film in sync, each on their own screen, joining with a code or an invite, friends on linked servers included.
- **Skip intro and Skip credits everywhere:** the server finds each season's shared intro and credits by sound, or from chapter names.
- **Optimized versions:** copies for phones or TVs made ahead of time, per title or for a whole library, played instead of converting live.
- Controlling another app keeps the same full-screen player, marked by a line along its top.

### Music
- **Sonic analysis:** the server listens to each song, for songs and artists that sound alike, radios by sound and a path from the song playing to another.
- **CarPlay and Android Auto:** recently played, playlists, artists and radios on the car's screen, through the app's queue.
- **Follow an artist** from their page: new albums arrive on their own.

### Library
- **Collections:** box sets made as films are matched, your own lists and smart collections, a row on each library, a page each, and "Part of" on titles.
- **Edit a title's info by hand:** title, sort, dates, summary, genres, studios and tags, each locked against refreshes until you unlock it.
- **Trakt, Simkl and Letterboxd:** watched titles, ratings and the watchlist synced both ways; Letterboxd files in and out, and its diary read.
- **Linked titles take their info and artwork from their server:** no local match needed, posters fetched over the link and kept, updates copied unless you locked them.
- **The wanted list** lets go of titles once they are in at the quality you want, and of a show once it has ended.

### People and the server
- **Finer parental controls:** hide titles by tag, show only tagged ones, and viewing hours outside which nothing plays.
- **Each person's history:** what they played, when, on which device and whether it was converted, with their top devices.
- **Activity log:** sign-ins, failed sign-ins, plays and every change to settings, users and libraries, kept 90 days.
- **Logs in the app:** the server's last 5,000 lines, live, filtered by level, area or words, copied or downloaded.
- **Nothing hidden:** the Advanced switch is gone; every option, path and id shows.

### Getting around
- **Back retraces the pages you visited**, like a browser, else goes Home. A TV never leaves Home on Back, and holding Back quits on Android TV, Samsung, LG and Xbox.
- **The queue opens along the right edge;** on a TV, holding Right opens it and holding Left lands on the sidebar's Home.
- **Top Shelf on Apple TV:** the newest movies and shows above Lithium's icon.
- A slightly darker ground in every app.

### Fixed
- A video keeps playing when a phone turns on its side.
- A streaming library's title that can't be streamed says why, instead of retrying.
- A phone's menu sheet spans the whole width again.
- On Apple TV, holding Down lands on the music bar's Play/Pause every time.
- Every app's splash sits on black, with no visible box on Apple TV.

## 0.7.0 — 2026-12-14

### Playback you can count on
- **Tunnels, dead zones and a server that drops out:** the video or song keeps playing from what's loaded, the player shows **Reconnecting…**, and it picks up where it was as soon as the server answers again, as many times as needed. A message shows only after 5 minutes without the server.
- **About 10 minutes loaded ahead** for video (less on TVs and phones, to fit their memory), and the current and next songs are held whole, so a tunnel doesn't stop the music or the queue.
- **A slow connection:** when you haven't picked a quality, the player lowers it on its own until playback is smooth, and raises it again when the connection allows. A new **1 Mb/s** quality for the slowest links.
- A long pause no longer ends the stream: press Play and it carries on.
- Where you stopped is saved even when the server was out of reach, and sent as soon as it answers.
- **Apple TV:** the same automatic reconnecting, a 10-minute buffer, and progress kept while the server is out of reach.

### Keep offline, everywhere
- **Android** phones, tablets and TVs: kept movies, shows and music play from the device, with the network off.
- **iPhone and iPad:** downloads carry on with the app in the background, and pick up where they stopped.
- Opening the app with no network (or the server out of reach) goes straight to your kept titles, which play at once. Before, it could stay blank or ask you to sign in.
- A browser that can't keep files no longer offers Keep offline.

### New
- **Find the scene:** moving along the timeline shows a picture of that moment, made by the server as you ask for it. Nothing is prepared ahead, nothing is stored.
- **Play plays the best copy**; its ▾ (or holding Play) holds the other ways to play. On every app, Apple TV included.
- **Haptics** on every control in the phone and tablet apps, with a switch in Appearance.
- **Keyboard shortcuts** on one sheet, in the profile menu. On Apple TV, the Remote buttons are in the profile menu.
- The server's overview lists its **linked servers** and their state.
- **Declare an issue** names the app and server versions, can attach a diagnostic report kept privately for the team, and works from the Apple TV.
- A splash with the animated logo at launch, and new app icons from the current logo.
- Holding Down closes the full-screen player.

### Fixed
- Menu items stay on one line.
- A song whose stream the server stopped plays on.
- A movie waiting for a TMDB key says so, instead of "Fetching posters and info".
- Resizing the window no longer reloads the page.

## 0.6.5 — 2026-12-14

### New
- **Watch trailer** on movies and shows, in every app: a trailer file next to the media plays first (it no longer counts as a copy), else the official one from TMDB. On Apple TV the server fetches it so it plays in the app.
- **Linked servers:** link your server with a friend's (Server → Settings → Linked servers). Their films and shows join your own libraries, for the people you choose, with no invite; a title you both have shows once, the best copy plays, and progress stays on your server. Each side sets what it shares, streams at once and quality.
- **Volume leveling** for music: songs (or whole albums) play at the same loudness, measured by the server (Settings → Playback).
- **Continue watching and Recently added:** an episode opens its season, where Play resumes it, or plays the next one you haven't watched (not yet on Apple TV).

### Faster
- **Changing pages** on tablets and computers: no more cross-fade, and a library's placeholders stay still while it loads.
- **Back** shows Home, a library or a title exactly as you left it, with its pictures, at once; a library doesn't load again.

## 0.6.4 — 2026-12-13

### New
- **Descriptions in your language:** titles, summaries and taglines in your libraries follow your own "Language of descriptions" (Settings → Languages), for movies, shows, seasons and episodes. Everyone on the server reads them in the language they chose.
- **Subtitles in sync:** a downloaded subtitle is matched to the voices on its own, and the player's Subtitle timing lets you move it by a tenth of a second, or sync it again. The timing is kept for everyone on the server.
- **Back always goes up:** an episode to its season, an album to its artist, then the library, then Home, however you got there. The page you go back to shows as you left it, with a quick fade.
- **Trackpad gestures:** two fingers sideways go back and forward; on the music bar they skip songs; in the video player they scrub, and a pinch fits or fills the picture; a pinch sizes a library's posters.
- **Media info** in every media menu: what the title is, its files, and their video, audio and subtitle streams.
- **Go to artist, show or library** in media menus.
- Holding Up opens the full music player while a song plays.
- **Apple TV:** Menu never leaves the app by accident: from Home it goes back to the top, and only holding it leaves.

### Fixed
- **iPhone:** a song starts within a few seconds, even away from home or from a slow server (it could take 30 seconds or more).
- **iPhone:** play and pause on the lock screen always work, and the app shows the right button.
- Radio stations on Home play when chosen, instead of opening a page.
- The video player keeps the colours of what plays instead of going back to orange.
- A title's "more" sits at the end of its description's second line, and its cover lines up with the top of the title.
- **Apple TV:** a library's name no longer hides under its controls, the search field fits its text, and pages open at their top.

## 0.6.3 — 2026-12-13

### New
- **Phones:** pages slide in over the one before, and Back (or a swipe from the left edge) shows it exactly as you left it, scrolled where it was, with nothing to load again. On iPhone the slides are native and smooth, even on older models.
- **Pressing a poster** sinks it a little, and the iPhone and Android apps add a light tap you feel.
- **Descriptions** show two lines with "more" on tablets, desktops and Apple TV; phones show them whole.
- **Loading pages look like the pages they become**, on every screen size: a title's header, playlists, a person, a server's status, the calendar, search, and the Music and Video tabs.
- Rediscover's **Show all** opens its own page.

### Faster
- **iPhone:** pictures load only near the screen and are let go far from it, so long libraries no longer run the app out of memory; no more blur redrawn on every frame.
- **Apple TV:** scrolling to the focused item is quicker and smooth, a title's colours change as soon as it ends, and pages cross-fade cleanly.

### Fixed
- Lyrics no longer make the player jump the first time they show.
- **Apple TV:** the calendar's focus no longer gets lost between days, holding Down and Play/Pause work on playlist pages, and the music bar shows the right Play/Pause.
- The full-screen player slides up from the bottom and follows your finger when dragged down.

## 0.6.2 — 2026-12-12

### New
- **iPhone and iPad app:** Lithium on your phone and tablet. Music keeps playing with the phone locked, with previous and next on the lock screen.
- **Phone player:** the full-screen player follows your finger, the queue slides up and drags down to close, and lyrics show in the cover's place.
- **Android phones** play music in the background, with a media notification.
- **Apple TV** matches the other apps' TV mode: the sidebar and its settings, the music bar, full player and queue, the video player's controls, and settings per server. Songs play through your equalizer. It feels smoother: the focus moves at once, with tvOS's own navigation sound, and **Colors from the artwork** can be turned off in Appearance.
- **Pages start where keys and remotes expect:** on Play, the first album, or a settings page's own control.
- **Stations and radios** tint the page with their colours, and a playlist shows the cover of the song hovered or playing behind it.
- **Customize the sidebar** from the icon beside the logo, the person menu, Home's settings or Appearance.
- Skipping in the player adds up (⟲ 10 / ⟳ 30), and swiping the player's Settings panel to the right closes it.

### Fixed
- Converted videos start on Apple TV even when the conversion is slow.
- Long Plex playlists are copied whole, matched by file, and the tracks missed are counted.
- A tap outside a menu closes it without also tapping what's under it.

## 0.6.1 — 2026-12-10

### New
- **Seek previews are gone:** no more pictures over the scrubber, on the web or Apple TV. The background job is now "Reading files" and only reads media info, and the server deletes its old preview pictures on its first start, freeing that space.

## 0.6.0 — 2026-12-10

### New
- **Music radios:** endless music picked by rules (genres, years, favorites, your ratings, what you haven't played lately, how much to discover), in Radio libraries. Start one from an artist, an album or a song, or make your own.
- **Listening history:** send what you play to **ListenBrainz** or **Last.fm** (now playing, plays and loved tracks), and import your past plays from them once. Link them in Settings → Music apps. For Last.fm, an admin enters a Last.fm API key in the server's Posters and info settings.
- **Jellyfin music apps:** Finamp, Manet, Feishin and Music Assistant play your music, as Jellyfin apps. They sign in with the same music app password as Subsonic apps.
- **Music on Sonos and DLNA speakers,** with the queue: next, previous, and jumping to any track from the cast bar. Sonos rooms that play together show as one speaker.
- **Home Assistant:** an integration that shows each open Lithium app, and each TV or speaker, as a media player. Browse your music, radios and playlists from Home Assistant and play them anywhere. It signs in with an API token with the Control permission.
- **Discord:** the desktop app can show what you listen to on Discord ("Listening to"). Turn it on in Settings → Playback.
- **Imports from Jellyfin and Navidrome:** an admin can bring in favorites, ratings, play counts and playlists once, in the server's Connections settings.
- **WhatsApp notifications:** link a WhatsApp number to the server and get notices there, with their poster.
- **Notifications choose what they tell you:** which libraries and genres, and what counts as new. Notices carry a poster, or a preview of the new titles, and an emoji for each kind.
- **About Lithium**, first in the profile menu: the version, the build, each server's version, and **Check for updates**.
- **Apple TV** catches up with the TV mode of the other apps: several servers at once, radios, stations and speakers, playlists you share or edit, subtitles found from the player, remote control of your other apps and voice commands (hold Play/Pause to search), live updates, Listening history, About, Sponsor and Share.
- **Share Lithium** and **Sponsor Lithium** from the profile menu, the You page and About (not on TVs).
- **Feedback** you send opens an issue on Lithium's GitHub, so you can follow it. Private details stay out of it.
- **Agent tokens** can be made never to expire, without Advanced settings.
- Radios are counted apart from stations on Home, library cards and rows.
- The music bar's cover shows an arrow on hover or focus: it opens the full player.
- No Beta badge beside the logo.

### Fixed
- Closing the profile menu no longer scrolls the page.
- A radio library's card says Ready to listen instead of waiting for a first scan.
- Notification settings open on servers that don't send new-title filters yet.

## 0.5.2 — 2026-12-09

### New
- **Check for updates** in the desktop app and the Server app: in Settings and in the tray menu. Both also check every hour, so an app left running in the tray still updates.
- **The website** shows the current version in its header and on the download page.
- **The API reference** marks every admin-only endpoint, as the server itself reports them.

### Fixed
- An admin-only request from someone else is refused with a clear message: "Only the server's owners and admins can do this".
- The REST API sidebar starts at its overview.
- The docs say who appears as an app to agents, and that servers connect directly or through a relay.

## 0.5.1 — 2026-12-08

### New
- **Music apps:** play your music in apps made for Subsonic servers, like Symfonium, Feishin, Tempo, Substreamer or Amperfy. Make an app password in Settings → Music apps; your Lithium password never goes to those apps.
- **Profiles of your account** replace households: one "Who's watching?" for your profiles on every server you use, and your data copied between those servers.
- **Lyrics** that a song doesn't have are found online (LRCLIB) and kept.
- **Web radio:** a Radio library of stations, picked from a directory or added by hand, with a logo you can upload and its country.
- **Server warnings on Home** for owners and admins: what needs fixing (a public name not verified, a failing backup, an indexer or connection in error…), each with a link to the page that fixes it. **Got it** hides a warning for you until it changes.
- **The Jobs page says what is playing**, and a job that waits says for what: background work pauses while anything plays, so playback never stutters.
- **Mark unwatched** on titles and clips you've started, from their menu.
- **Server notification channels** for the server's own news, and **emails** in a Lithium template.
- **Turn a server off for a while** in Settings → Servers: it stays signed in, and nothing from it shows until you turn it back on.
- **Discover, the calendar and search** use the server's TMDB key: no key needed in each app.
- **Try the equalizer by genre**, a new step when you start.
- **Voice:** tap the mic and it acts once you stop talking.
- **Backspace goes back** when you're not typing in a field.
- **Setup:** the Libraries step can wait.
- Server addresses typed without `https://` get it.
- **Mark watched or unwatched** shows on tiles at once, and a title you mark leaves Continue watching right away.
- **Clips** get a frame of their video as their picture, and tiles of different shapes in a row share one height.
- **Starting a video** shows a black loading screen, with no flash of the page between two videos.
- **Playlists** list their songs like an album's tracks, keeping the handle to reorder, the cover and Remove.
- Clicking the page's own sidebar link again scrolls back to the top.
- **Voice** commands speak only when they couldn't act, not to repeat what they did.

### Fixed
- **Linux desktop app:** the window no longer freezes after its first screen on some graphics setups (NVIDIA, some Wayland desktops), and audio and video play without GStreamer installed.
- Profiles sit in the first level of settings, saving one needs no password, and Add a PIN works.
- Dragging a tile no longer shows "Drop a .torrent file".
- Text can be selected only in running text and fields, not in buttons and tiles.
- A backup that finishes at once still shows in the list.
- A native macOS 26 icon.
- **Firefox:** a subtitle chosen a second time shows, and turning subtitles off no longer leaves a line on screen.
- The tablet menu drawer has no ✕: Escape, Back or a tap outside closes it.
- **Radio:** a live station's bar no longer shows shuffle, repeat or the queue, and a station's Edit and Remove are in its menu (right-click or long press) instead of a ⋯ button.
- **Radio:** when the station directory (Radio Browser) is down, the message says so and points to adding the station yourself.
- Album covers in Coming this week and Discover rows are as tall as the posters beside them.
- Closing the player no longer leaves its colours (or a hovered tile's) on the page.

## 0.4.0 — 2026-12-08

### New
- **Lithium Server app** for macOS, Windows and Linux: runs your server from the menu bar or tray, with a first-launch setup, the server's name and backups.
- **Server backups** that restore a whole server, or move it to another machine.
- **Server archives that run everywhere**, for more platforms (Linux on Arm, 32-bit Arm, Windows on Arm), and a Docker image.
- **Phones:** a phone layout with a bottom tab bar, Music, Video and You pages, settings as a list of pages, and safe areas.
- **Full-screen music player** with gestures, a sleep timer, details and the album's colours. Picking a song opens it on phones only.
- **Synced lyrics** from `.lrc` files beside the songs, or from their tags, in the full-screen player.
- **Now playing** shows a song's square album cover, its artist and album, each linked to its page. Music tints the page like video does.
- **A drawn cover** for music that has no picture at all.
- **A server that isn't answering** shows as such, with a message its owner can leave.
- **The setup wizard** adds network shares, several libraries at once, warnings about folders, every service, and your other apps.
- **Play a playlist** straight from its Home row.
- **Back and Forward** return keyboard focus where it was.
- **The header slides away** while you scroll down on a tablet, and comes back when you scroll up.
- **A new default backdrop:** a faint amber glow, like the website's.
- **Desktop app:**
  - the welcome screen lists what's nearby and offers to run Lithium Server on this computer;
  - "Open in Lithium" from elsewhere brings the window forward, across Spaces and desktops;
  - the window can shrink to phone width;
  - typing in the tray player opens its search.

### Fixed
- The page keeps its colours when the next song starts.
- Arrow keys stay in a row of tiles, and Left and Right go beside a wide control, not to the row below.
- Keys land on Home's first row, even when a lower row loads first.
- Space plays or pauses anywhere but in a text field, including a song restored at start.
- Escape on the PIN screen goes back to the profiles.
- The sidebar fits 8 libraries and the playlists on a 1280×800 screen.
- The music bar's timeline and the server overview fit their space on tablets.
- The jump bar marks the letter jumped to.
- Settings cards open by themselves once their settings load.
- A device that already knows a server can still take a link code, and joining a home server keeps its form open.
- Signing in on a TV app stays in the app.
- A refused household token no longer signs the person out.
- Songs show their album's cover, and Now playing lists each person's item once.
- The Monitored switch only shows on matched movies and shows.
- The desktop app never reopens on the tray player's page; the tray player searches every signed-in server.
- Smoother scrolling on Home.

## 0.3.0 — 2026-12-06

### New
- **Your apps work together:** each reports what it plays, and one app's player can control another. The Remote panel controls your other apps.
- **Notifications**, sent to each person's own channels, with their settings. Settings are now grouped by subject in cards.
- **Desktop tray player:** a mini player in the menu bar or tray that takes on the song's artwork colours, and keeps Lithium running when the window closes. It can be turned off in Settings → Devices.
- **A progress bar** while a desktop update downloads and installs.
- **Raycast extension** with the command palette's commands; one command catalog shared by both. Browse artists, then albums, then tracks.
- **Rotten Tomatoes scores** across the library, Discover and Settings, with rating icons.
- **Top listened** on Home; About this server and Most listened on the server overview, now in tabs (Status, Activity, Collection, System).
- **Languages** for indexers and streaming libraries, each person picking theirs. Indexers say whether their torrents may be streamed.
- **A "manage" token level** for agents, and adding songs to an app's queue.
- Adding or editing an indexer opens in a dialog.

## 0.2.0 — 2026-12-05

### New
- **A complete torrent client:** details, queue, limits, port forwarding, a weekly speed schedule, a watch folder, a low-disk guard, removal when done, search, .torrent files dropped anywhere, and Music as a destination.
- **Agents:** API tokens with scopes, an MCP endpoint, and AI agents that drive your open apps.
- **Voice:** choose the language you speak; voice commands answer aloud; hold the mic in a text field to dictate (also on Android).
- **Connections:** Sonarr, Radarr and Lidarr titles are imported once, with each title's library suggested from its genres and studio, or by an AI model. Plex sync reads every library.
- **Monitoring:** a Monitored switch on movies, shows, albums and artists; followed artists get their new albums. Choose how often indexers are checked.
- **Wanted:** a wanted title's releases are listed on arrival, and Grab takes the best match.
- **Feedback:** request a feature or report an issue from the app, with diagnostics you see before sending.
- **Cmd+P** finds anything; **Cmd+Shift+P** lists actions.
- Connect to a home server or start one on this computer, and join a household later.
- Episodes go in "Season 01" folders by default; downloads are always named with the naming templates.

## 0.1.0 — 2026-12-05

The first release: the media server, automatic downloads with the built-in torrent engine, and one app for desktops and TVs.
