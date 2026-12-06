# Spec Delta

## Purpose

Lets each person choose what Lithium tells them about and where it reaches them (Telegram, Discord, Slack, email, ntfy, a webhook, or their device), sent by the server even when no app is open.

## ADDED Requirements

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
