## ADDED Requirements

### Requirement: Settings pages are one vertical list
Outside phones, personal settings and a server's pages SHALL be listed in one column beside the page
shown, in named groups, with the page shown marked. Each group SHALL open and close from
its name, start closed unless the page shown is in it, and stay as the device left it. A closed group SHALL be marked when the page shown
is in it, and show what waits in it. Pages the person doesn't have, and
groups left empty, SHALL NOT show. The list SHALL stay in view while the page scrolls.

#### Scenario: A server's settings
- **WHEN** an admin opens a server
- **THEN** every page of the server is in the list, at its top level or in Library settings, Downloading, People and Server, which are closed

#### Scenario: A friend's account
- **WHEN** a friend signed in from another server opens Settings
- **THEN** the list has no Profiles, Notifications, Watch history, Music apps or Agents & API

#### Scenario: A closed group
- **WHEN** a person leaves People closed and comes back later on the same device
- **THEN** People is still closed, and its heading shows the requests waiting

### Requirement: The list works with arrow keys alone
Up and Down SHALL move between rows and group names. OK on a group's name SHALL open or close it. OK on a
row SHALL open the page and leave focus on its row.
Right SHALL enter the page where it starts. Left in the page SHALL come back to the row of the page shown,
and Left again SHALL reach the app's sidebar. A page opened from elsewhere SHALL start on its content.

#### Scenario: Going through pages
- **WHEN** a person presses Down then OK several times in the list
- **THEN** each page shows in turn and focus never leaves the list

#### Scenario: Into a page and back
- **WHEN** a person presses Right, moves down the page, then presses Left
- **THEN** focus is on the list's row of the page shown
