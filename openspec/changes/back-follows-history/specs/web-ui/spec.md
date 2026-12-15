## ADDED Requirements

### Requirement: Back retraces the pages visited
Back (the Back button, Escape, Backspace outside fields, ⌘[ or Alt+←, the mouse's back button, a trackpad's two-finger swipe, a remote's Back) SHALL first close an open dialog, menu or player, else go to the page visited before the shown one. When no page was visited before it in this session (the app opened straight onto a page), Back SHALL go to Home in the shown page's place. Back on Home SHALL do nothing; in TV mode it SHALL bring Home back to its top. The Back button SHALL show on every page but Home (on a phone, not on its tab pages). The native apps SHALL reach this Back through `window.lithiumBack()`, which SHALL return false when nothing happened (on Home).

#### Scenario: An album opened from Home
- **WHEN** the person opens an album from a Home row and presses Escape
- **THEN** Home shows, and Escape again leaves it on Home

#### Scenario: An artist reached from an album
- **WHEN** the person opens an album, goes to its artist from a track's menu and presses Back
- **THEN** the album shows again

#### Scenario: A link straight to an album
- **WHEN** the app opens on an album's address and the person presses Back
- **THEN** Home shows
