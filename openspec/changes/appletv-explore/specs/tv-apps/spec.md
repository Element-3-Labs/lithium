## ADDED Requirements

### Requirement: Apple TV search matches the web's
The Apple TV app's Search SHALL open with its field focused; selecting the field SHALL open the system keyboard, into which Siri can dictate. It SHALL search the server as the person types, and list the person's own titles under "In your libraries", loading more as the remote reaches the end. It SHALL then list the providers' movies and shows they don't own under "More titles", each marked when a streaming library has it. It SHALL use the web's words for an empty, failed or pending search.

#### Scenario: Finding a title
- **WHEN** the person types the name of a movie in their library
- **THEN** it shows under "In your libraries", and selecting it opens its title page

### Requirement: Apple TV Discover matches the web's
Discover SHALL show the web's provider rows for Movies, Shows or Music, and the genres of the kind. Each row SHALL have "Show all", which opens its titles in a grid that loads more pages. A provider title's tile SHALL say whether it is Available, streams, is being checked or was Requested. Holding select on a tile SHALL offer Open, Request to add (when the person may ask) and Add to each streaming library that takes it. Focus SHALL land on the first tile.

#### Scenario: Choosing a kind
- **WHEN** the person selects Shows
- **THEN** the rows become the providers' show rows

#### Scenario: Asking from a tile
- **WHEN** the person holds select on a title not here and chooses Request to add
- **THEN** its page opens with the request dialog

### Requirement: Apple TV calendar matches the web's
The Calendar SHALL show a week's seven days side by side, each listing its releases (shows, movies, albums) and scrolling on its own. Today SHALL be ringed and focused when the page opens. It SHALL offer:
- Previous week, This week and Next week, and the week's dates;
- the kinds All, Shows, Movies and Music;
- Genre and Network choices;
- "Only my libraries", remembered on the device. Kids profiles always see only their libraries.

Each line SHALL say whether the title is here, streams or was requested.

#### Scenario: Opening the calendar
- **WHEN** the person opens the Calendar
- **THEN** this week shows with today's first release focused

### Requirement: Apple TV requests match the web's
Requests SHALL let a person who may ask search for a movie, a show or an album. Choosing a result SHALL send a request, with an optional message. "What you asked for" SHALL list each request with its state in the web's words; it SHALL offer Open once the title is here, and Withdraw while the request waits. The list SHALL take the focus on arrival. The app SHALL NOT offer any admin action on requests. A person who may not ask SHALL see the web's explanation.

#### Scenario: Withdrawing a request
- **WHEN** the person selects Withdraw on a waiting request
- **THEN** it leaves the list

### Requirement: Apple TV playlists match the web's
Playlists SHALL show the person's playlists and those shared with them as covers, with:
- the choices All, Mine and Shared with me, and "Find a playlist";
- "N new" on covers others added to;
- "New playlist" (a name and what it takes).

Holding select on a cover SHALL offer Open, Play, Shuffle, Add to queue, Show on Home or Remove from Home, Pin to sidebar or Remove from sidebar, Leave… (shared) and Delete… (own, confirmed).

A playlist's page SHALL show:
- its cover, owner, name, description, rules, count and members;
- Play, Shuffle and ⋯;
- its entries, each with "Play from here", and a menu of Play next, Add to queue, Go to album and, with the right, Move up, Move down and Remove.

Opening a playlist SHALL mark it seen. Videos SHALL play in the player. Music SHALL open the play queue.

#### Scenario: Playing a playlist of videos
- **WHEN** the person selects Play on a playlist whose first entry is a movie
- **THEN** the movie plays in the player

### Requirement: Apple TV Home shows Coming this week
Home SHALL show "Coming this week" after "New episodes for you", in the web's order: the next 7 days' releases from the person's libraries (albums by the libraries' artists), each tile captioned with its weekday. The row SHALL have its Movies, TV Shows and Music toggles and "Show all", which opens the Calendar. Home settings SHALL show or hide it.

#### Scenario: A new episode this week
- **WHEN** a show in the person's library airs an episode in the next 7 days
- **THEN** it shows in "Coming this week" with its weekday and episode
