# notifications Specification

## Purpose
What the server tells people and admins, through which channels, and the choices each has over it.

## Requirements

### Requirement: A WhatsApp number linked to the server
Admins SHALL link one WhatsApp number to the server in Server → Settings → Notifications, by QR code or by pairing code, see whether it is connected and as which number, and unlink it. Only admins SHALL see or change it. The session SHALL survive a restart.

#### Scenario: Linking by QR code
- **WHEN** an admin starts linking and scans the QR code with WhatsApp
- **THEN** the card shows the number as connected

#### Scenario: Not an admin
- **WHEN** someone who isn't an admin asks for the linked number or its groups
- **THEN** the server answers 403

#### Scenario: Unlinking
- **WHEN** an admin unlinks the number
- **THEN** the session is removed and WhatsApp channels fail with "No WhatsApp number is linked"

### Requirement: WhatsApp channels
A person SHALL be able to add a WhatsApp channel with a phone number, and an admin a server channel that posts to one of the linked number's groups, picked from a list. Both SHALL send from the linked number. Without a linked number the kind SHALL be shown but not choosable, saying an admin links a number first.

#### Scenario: A personal channel
- **WHEN** a person adds WhatsApp with +41 79 123 45 67 and presses Test
- **THEN** the linked number sends the test message to that number

#### Scenario: A group
- **WHEN** an admin adds a WhatsApp server channel and picks the group "Family"
- **THEN** notifications that channel carries are posted in "Family"

#### Scenario: Nothing linked
- **WHEN** no number is linked
- **THEN** the WhatsApp kind is greyed out with why

### Requirement: The notifications a person can get
The server SHALL offer these notifications.

For everyone:
- **Request decided**: your request was accepted or declined.
- **Request available**: what you asked for has arrived.
- **New episode**: a new episode of a show you watched in the last 90 days or monitor.
- **New in libraries**: new titles after a scan, one summary per library.
- **Shared with you**: a playlist shared with you. (Household and link invitations go to people without an account here yet, so no channel of theirs can be reached.)

For admins only:
- **New request**: someone asked for a title.
- **Download done**: a download was imported.
- **Download failed**: a download failed or got stuck.
- **Server problem**: a scan failed, a connections sync failed, a share went offline, or free storage fell under 5% (at most once a day).
- **Update available**: a newer Lithium version is out (once per version).

Each notification SHALL carry:
- a title;
- a short body;
- where relevant, a link that opens the title in Lithium.

A person SHALL only be told about titles they are allowed to see. Their libraries and their age limit apply.

#### Scenario: Your request arrives
- **WHEN** a title Sam requested is imported
- **THEN** Sam gets "Request available" with the title and a link to it, and nobody else gets it

#### Scenario: A plain user and admin notifications
- **WHEN** a download fails
- **THEN** admins who want "Download failed" get it, and users who aren't admins never do

#### Scenario: A new episode of a show you follow
- **WHEN** a scan adds episode 5 of a show Alex watched last week
- **THEN** Alex gets "New episode", and Lee, who never watched it, doesn't

#### Scenario: Outside your libraries
- **WHEN** new titles arrive in a library Lee can't see
- **THEN** Lee gets no "New in libraries" for them

### Requirement: Switches per person
Each person SHALL have:
- a main switch for all their notifications;
- a switch for each notification they can get.

The defaults SHALL be: the main switch on, and every notification on. A person only gets them once they add a channel.

#### Scenario: Main switch off
- **WHEN** Alex turns the main switch off
- **THEN** no notification reaches any of Alex's channels, whatever else is on

#### Scenario: One notification off
- **WHEN** Alex turns "New in libraries" off
- **THEN** Alex gets no "New in libraries", and still gets the other notifications that are on

### Requirement: Channels
A person SHALL be able to add, rename, turn on or off, and delete their own channels, of these kinds:
- **Telegram**: a bot token and a chat id;
- **Discord**: a webhook URL;
- **Slack**: a webhook URL;
- **Email**: an address;
- **ntfy**: a topic, with an optional server (default ntfy.sh) and an optional access token;
- **Webhook**: a URL that receives a POST of JSON with the notification's key, title, body and link;
- **This device**: the app on the device it was added from, as a system notification.

Channel rules:
- A person SHALL only see and change their own channels.
- An Email channel SHALL be offered only once an admin has set up the server's email.
- A channel turned off SHALL get nothing.
- **Test** on a channel SHALL send a test message and say whether it arrived or what failed.
- A failed delivery SHALL be tried once more. The channel then shows its last error until a delivery succeeds.

#### Scenario: Adding Telegram
- **WHEN** Alex adds a Telegram channel with a bot token and a chat id, and presses Test
- **THEN** Alex's Telegram chat receives a test message from Lithium, and the channel says it worked

#### Scenario: A wrong token
- **WHEN** the token is wrong and Alex presses Test
- **THEN** the channel shows the error Telegram returned, and nothing is sent elsewhere

#### Scenario: This device
- **WHEN** Alex adds "This device" from the desktop app and allows notifications there
- **THEN** Alex's notifications show as system notifications on that computer while the app runs, and on no other device

### Requirement: Overrides per channel
Each channel SHALL be able to override each notification: same as the person's switch (the default), on, or off.

A notification SHALL reach a channel when all of these hold:
- the person's main switch is on;
- the channel is on;
- the channel's override says on, or it says "same" and the person's switch for that notification is on;
- the notification is not for admins only, or the person is an admin.

#### Scenario: Off on one channel
- **WHEN** "New in libraries" is on, and Alex's Telegram channel sets it to off
- **THEN** Alex's other channels get it and Telegram doesn't

#### Scenario: On for one channel only
- **WHEN** "Download done" is off, and an admin's Discord channel sets it to on
- **THEN** that admin gets "Download done" on Discord only

### Requirement: Secrets stay on the server
Channel secrets SHALL be stored sealed on the server: bot tokens, webhook URLs, access tokens and the SMTP password.

The API SHALL never return them. It only says whether one is set, and a secret left blank on edit SHALL keep the saved one.

#### Scenario: Reading channels back
- **WHEN** Alex lists their channels
- **THEN** the Telegram channel shows its chat id and "token saved", never the token

### Requirement: The server's email
An admin SHALL be able to set the server's email in Server settings → Email:
- the SMTP host and port (default 587);
- the security (STARTTLS by default; TLS or none under Advanced);
- a user and password;
- the sender's address.

The page SHALL also offer **Test**, which sends to the admin's own address. Without an email set up, no Email channel can be added, and existing ones show that email isn't set up.

#### Scenario: Setting up email
- **WHEN** an admin saves the SMTP settings and presses Test
- **THEN** a test message reaches the admin's address, or the page shows what the SMTP server answered

### Requirement: Settings → Notifications
Each person SHALL find in Settings → Notifications, for the server they are on:
- the main switch;
- the notifications they can get, grouped "For you" and "For admins" (admins only), each with a one-line description;
- their channels, each with its switch, Test, last error, overrides, and Delete;
- **Add a channel**, listing the kinds, with a short line saying how to get each value (for example, creating a Telegram bot).

The page SHALL:
- work with a D-pad and a keyboard alone, with visible focus;
- put expert fields (the ntfy server, the SMTP security) behind Advanced, with working defaults.

The device's former switches for downloads, library and requests SHALL be removed. Playback and casting pop-ups keep their device switches.

#### Scenario: From a TV remote
- **WHEN** someone opens Settings → Notifications with a remote
- **THEN** focus lands on the main switch, and every switch, override and button is reachable with the arrows and OK

### Requirement: The server's own channels
Admins SHALL manage channels of the server itself (Telegram, Discord, Slack, Email, ntfy, Webhook; not "This device") in Server → Settings → Notifications. Each SHALL carry only the notifications chosen for it among new in libraries, new episodes, request available, new request, download done, download failed, server problem and update available, and only about the libraries chosen for it (every library by default). A new channel SHALL carry new in libraries, new episodes and request available. Only admins SHALL list or change them, and their secrets SHALL never be returned.

#### Scenario: A scan in a public channel
- **WHEN** a scan adds titles to Movies and a server channel carries new in libraries
- **THEN** that channel gets one notice about them ("2 new movies") once, and each person's channels still get it as they chose

#### Scenario: A library left out
- **WHEN** a server channel is limited to another library
- **THEN** it gets nothing about Movies

#### Scenario: Admin news only when switched on
- **WHEN** a download is imported
- **THEN** only server channels that carry download done get it

#### Scenario: Not an admin
- **WHEN** someone who isn't an admin asks for the server's channels
- **THEN** the server answers 403, and the Channels card isn't shown to them

#### Scenario: Turned off
- **WHEN** an admin turns a server channel off
- **THEN** nothing more is posted to it

### Requirement: Nothing personal on server channels
Notices for given people (request accepted or declined, shared with you, and the personal copies of new episodes and request available) SHALL never reach a server channel. Server channels SHALL get a public version instead: new episodes once per show whatever the number of followers, and "Now available · Title" once per title, without who asked.

#### Scenario: A new episode with two followers
- **WHEN** a new episode of a show two people follow arrives
- **THEN** each follower is told once, and a server channel carrying new episodes is told once

#### Scenario: A request arrives
- **WHEN** a title someone requested arrives
- **THEN** server channels get "Now available" with the title, and not the requester's name

### Requirement: New titles are told once their details are in
New-media notices ("N new in <library>", new episodes, new albums) SHALL be sent once the new movies, shows and albums have left metadata matching, or 30 minutes after the scan that found them. Scans of the same library in that time SHALL make one notice.

#### Scenario: Waiting for details
- **WHEN** a scan adds a movie whose details are still being fetched
- **THEN** nothing is sent until its details are in, or 30 minutes have passed

### Requirement: Each person's list holds only what they may see and chose
A new-media notice SHALL list, for each person and channel, only the titles that person may see (library access, age limit, chosen languages, shown titles) and that the channel's filters keep. A notice with nothing left SHALL NOT be sent. Server channels SHALL list only shown titles that their filters keep.

#### Scenario: An age limit
- **WHEN** a scan adds a film rated 16 and one rated 6, and Sam's age limit is 12
- **THEN** Sam's notice says "1 new movie" and lists only the film rated 6

### Requirement: Filters
A person SHALL choose libraries (every library, or chosen ones), genres to skip, and what counts as new: movies, new shows, new seasons, specials, albums, videos. Specials are off by default; everything else is on. Each of the person's channels SHALL use these ("As above") unless it sets its own. Server channels SHALL choose genres to skip and what counts as new, beside their libraries. A person's libraries SHALL be kept per server and not synced to the person's other servers.

#### Scenario: A channel of its own
- **WHEN** Alex keeps every library, but their Telegram channel chooses only Movies
- **THEN** new shows reach Alex's other channels and not Telegram

#### Scenario: Skipping a genre
- **WHEN** Alex skips Horror and a scan adds two films, one of them Horror
- **THEN** Alex's notice lists only the other film

### Requirement: Albums and first scans
A music library's new titles SHALL be told by album ("Album (Artist)", with its cover). A library's first scan SHALL send one notice, "<Library> is ready: N titles". A title of the same library, kind, title and year announced in the last 30 days SHALL NOT be announced again.

#### Scenario: A new library
- **WHEN** an admin adds a Movies library holding 2,000 films
- **THEN** people get "Movies is ready: 2,000 titles", not a list

### Requirement: Channel addresses stay off the server's network
A non-admin's webhook, Discord, Slack or ntfy address SHALL NOT resolve to a loopback, private, link-local or unique-local address. It SHALL be refused when saved and not delivered to when sending. Admins MAY use such addresses.

#### Scenario: A user aims at the router
- **WHEN** a user saves a webhook to `http://192.168.1.1/hook`
- **THEN** it is refused: "the address points at the server's own network"

### Requirement: New-media notices say the most specific thing they can
A new-media notice SHALL be worded from what it holds, the most specific way that fits:
- one show's new episodes: "1 new Friends episode" or "2 new Friends episodes", with their numbers ("S03E10, S03E11") as the text when all are known and there are at most 10;
- a new show or season that came with one episode SHALL be told as that episode;
- one kind of title, of one artist or show: "1 new System of a Down album" or "2 new Severance seasons", their names as the text;
- one kind of title: "2 new movies", "1 new show", "3 new albums", the titles as the text;
- otherwise: "N new in <library>", or "N new episodes" across several shows.

#### Scenario: One new episode
- **WHEN** episode 10 of season 3 of Friends, which was already there, arrives
- **THEN** its followers and the server's channels get "1 new Friends episode" with "S03E10"

#### Scenario: Two films
- **WHEN** a scan adds Predator and Godzilla to Movies
- **THEN** the notice says "2 new movies" with "Predator, Godzilla"

#### Scenario: A film and an album
- **WHEN** a notice holds a film and an album
- **THEN** it says "2 new in <library>"

### Requirement: An episode is told once
An episode told in the last 30 days SHALL NOT be told again when it is found again (its file replaced or moved), known by its show's title and year and its season and episode numbers.

#### Scenario: A file replaced
- **WHEN** an episode already told is downloaded again in better quality and its old file removed
- **THEN** no new notice is sent about it
