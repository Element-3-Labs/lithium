## ADDED Requirements

### Requirement: Apple TV radio libraries
A radio library on Apple TV SHALL show "Made for you" first (the server's suggested radios), then its stations and radios as square tiles with "N stations · N radios". Selecting a station SHALL play it live in the music bar, with the LIVE tag, its country and genres, and Previous and Next station; a station that fails SHALL say "This station can’t play right now." Selecting a radio, a Made for you tile, or "Start radio" on an artist, album or song SHALL play an endless radio that asks the server for more songs as it runs low, shown as "Radio · <name>" without shuffle or repeat. When Made for you has radios, its first one SHALL take the focus on arrival.

#### Scenario: Playing a station
- **WHEN** the person selects a station tile
- **THEN** the bar plays it live with the LIVE tag and no timeline

#### Scenario: A radio refills
- **WHEN** three songs or fewer are left in a radio's queue
- **THEN** the TV asks the server for more and appends them, and the music doesn't stop

### Requirement: Apple TV remote control and voice
While signed in, the Apple TV app SHALL report what it shows and plays to the server, and SHALL obey commands from the person's other apps and agents (open a page, play, pause, seek, next, previous, play a queue, edit the queue, words), with a notice naming who sent them. "Your other apps" SHALL list the person's other open apps and control the chosen one. "Speak a command" SHALL take dictated or typed words and act on them as the web's voice commands do, playing a station, a radio or music named clearly, and otherwise opening Search with the words. Holding Play/Pause outside the video player SHALL open Search.

#### Scenario: Another app opens a page
- **WHEN** another app of the person sends "open /search" to the TV
- **THEN** the TV shows Search and answers with what it shows

#### Scenario: Starting a radio by voice
- **WHEN** the person says "start radio Origin of Symmetry"
- **THEN** a radio seeded by that album plays

### Requirement: Apple TV personal features match the web's TV mode
The Apple TV app SHALL offer, with the web's labels: playlists' Share…, Edit details… and smart playlists' rule editor; Find subtitles… in the player's settings; Notifications → New titles filters; Music apps → Listening history; About {version} with the app's and the servers' versions (no Check for updates on Apple TV); Sponsor Lithium and Share Lithium with QR codes; and Play on… for music to speakers and DLNA TVs, with a cast bar to control them. It SHALL sign in to several servers and merge them as the web does. Nothing for admins SHALL appear.

#### Scenario: Sending music to a speaker
- **WHEN** the person picks a speaker in the music bar's Play on…
- **THEN** the queue plays there from the current song and the cast bar controls it
