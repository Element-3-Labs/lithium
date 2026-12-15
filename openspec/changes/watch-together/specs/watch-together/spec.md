## ADDED Requirements

### Requirement: Starting and joining a group
A signed-in person SHALL be able to start a group on a film, an episode or a video they can see through `POST /api/v1/together` (`item_id`, `position`), which SHALL return the group (a 6-character code, the title, the members, playing or paused, the position) and the caller's member key. Starting a group SHALL leave any other group the device was in. Other titles SHALL get `400`. `POST /api/v1/together/join` (`code`, in any case) SHALL add the caller to the group. A code SHALL give `404` when the caller can't see the group's title, or when no group has it. A group SHALL hold at most 20 members (`409` past that). It SHALL end when its last member leaves (`POST /api/v1/together/{code}/leave`), or after 6 hours with no activity. When its host leaves, the next member SHALL host.

#### Scenario: Joining by code
- **WHEN** Alex starts a group on a film and Sam, who can see the film, types its code in lower case
- **THEN** Sam joins, both are members, and Alex's apps hear the new member

#### Scenario: A title the person can't see
- **WHEN** someone without access to the film's library types the group's code
- **THEN** the server answers that no group has the code

### Requirement: Playing in sync
`POST /api/v1/together/{code}` SHALL set the group playing or paused at a position (`playing`, `position`), or mark the caller buffering or ready (`buffering`). Only members SHALL change a group (`403` otherwise). Each change SHALL reach every member's open apps as a `together` event, naming who made it. While a member buffers, the group SHALL wait, for 30 seconds at most per member. Its position SHALL not move while it waits. The apps SHALL follow the group: they play or pause with it, jump to its position when more than 2 seconds apart, and pause while another member buffers.

#### Scenario: Pause for everyone
- **WHEN** Alex pauses the film in a group with Sam
- **THEN** Sam's player pauses at the same moment of the film

#### Scenario: Waiting for someone
- **WHEN** Alex's player runs out of data while the group plays
- **THEN** Sam's player pauses until Alex's plays again, then both go on from the same point

### Requirement: Inviting people
A member SHALL be able to list the people of their server to invite (`GET /api/v1/together/invitees`, without link accounts) and invite one (`POST /api/v1/together/{code}/invite`), which SHALL send a `together.invite` event (code, title, who invites) to that person's open apps. It SHALL answer `409` when they have none open. The apps SHALL offer to join.

#### Scenario: An invite
- **WHEN** Alex invites Rita while her app is open
- **THEN** her app asks whether to watch the film with Alex, and Join plays it in the group

### Requirement: Friends on linked servers
A person SHALL be able to join a group on a linked server with its code through their own server. Their server SHALL try its active links, forward their calls as its link account (naming the member), and relay the group's changes to them as `together` events, with the title's id and member keys as their own server knows them. It SHALL send `together.ended` when the group is gone. A group started on a linked server's title SHALL live on that server. Only link accounts SHALL wait on a group's changes (`GET /api/v1/together/{code}/wait`).

#### Scenario: A friend's server
- **WHEN** Sam's server is linked to Alex's and Sam types the code of Alex's group
- **THEN** Sam joins through their server and plays the film from Alex's server in sync

### Requirement: In every app
The web app, the desktop and TV apps built on it, and the Apple TV app SHALL start a group from a title's menu. They SHALL join one by code from the person's menu (and the web's command palette), and answer invites. Their players SHALL follow the group and show a group button with its code, its members, the invite list and Leave. The keyboard and the remote SHALL reach all of it.

#### Scenario: From a TV remote
- **WHEN** someone on a TV opens "Join a group watching together"
- **THEN** the code field has the focus, and Join plays the group's title
