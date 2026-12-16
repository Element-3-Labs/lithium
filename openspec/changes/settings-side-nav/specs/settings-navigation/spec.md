## ADDED Requirements

### Requirement: Settings pages are one vertical list
Outside phones, personal settings and a server's pages SHALL be listed in one column beside the page
shown, in named groups that are all open, with the page shown marked. Pages the person doesn't have, and
groups left empty, SHALL NOT show. The list SHALL stay in view while the page scrolls.

#### Scenario: A server's settings
- **WHEN** an admin opens a server
- **THEN** every page of the server is in the list, under Libraries, Downloads, People and Server, and Requests carries its waiting count

#### Scenario: A friend's account
- **WHEN** a friend signed in from another server opens Settings
- **THEN** the list has no Profiles, Notifications, Watch history, Music apps or Agents & API

### Requirement: The list works with arrow keys alone
Up and Down SHALL move between rows, across groups. OK SHALL open the page and leave focus on its row.
Right SHALL enter the page where it starts. Left in the page SHALL come back to the row of the page shown,
and Left again SHALL reach the app's sidebar. A page opened from elsewhere SHALL start on its content.

#### Scenario: Going through pages
- **WHEN** a person presses Down then OK several times in the list
- **THEN** each page shows in turn and focus never leaves the list

#### Scenario: Into a page and back
- **WHEN** a person presses Right, moves down the page, then presses Left
- **THEN** focus is on the list's row of the page shown
