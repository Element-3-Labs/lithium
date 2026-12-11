## ADDED Requirements

### Requirement: Apple TV settings reach the web's TV mode
The Apple TV app's personal settings SHALL offer every setting the web's TV mode offers, with its labels, in its order, except server administration. Agents & API SHALL be offered (Your tokens with Revoke; New token with what it's for, its level and when it stops; the new token shown once with a QR code). With several servers in use, the per-server pages (Account, Languages, Notifications, Devices, Music apps, Agents & API) SHALL show "Settings for" and a pill per server, and read and save that server's settings; an account card's scope SHALL read "Your account · <server>". The section pills SHALL open their page so that Back returns to the previous one. Notifications SHALL list the person's channels with their status, switch, Test, overrides, New titles and Remove, and add channels of the web's kinds (not "This device"). Playback SHALL save Crossfade between songs, the Equalizer (on or off, preset, Flat) and what the TV remembers (the play queue, where the song was), and the TV SHALL honour Remember. Devices SHALL have Agents, and the TV SHALL refuse agents' commands while it is off. Servers SHALL offer Link a device. Settings this TV keeps (ratings, crossfade, Home's rows) SHALL be the person's, kept on each of their servers through `/me/sync`, and shown as "You, on every device".

#### Scenario: Settings of another server
- **WHEN** the TV uses two servers and the person selects the second one's pill on Languages
- **THEN** the page shows and saves the person's languages on that server

#### Scenario: Back within Settings
- **WHEN** the person opens Settings, selects Playback, then presses Menu
- **THEN** Account shows again

#### Scenario: A new token
- **WHEN** the person makes a token in Agents & API
- **THEN** its secret shows once, with a QR code, and it is listed under Your tokens

#### Scenario: Agents turned off
- **WHEN** Agents is off in Devices and an agent sends this TV a command
- **THEN** the TV doesn't run it and answers that agents may not control it

#### Scenario: Ratings on every device
- **WHEN** the person turns Rating icons off on the TV
- **THEN** the choice is stamped and given to their servers, and their other devices follow it
