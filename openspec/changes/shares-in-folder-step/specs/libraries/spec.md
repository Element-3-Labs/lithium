## MODIFIED Requirements

### Requirement: Folder picker
`GET /api/v1/filesystem?path=<dir>` (admins only) SHALL list the non-hidden subdirectories of an absolute server path (name and full path, and for one the server can't read, the reason in plain words), plus the parent path. The check SHALL not open the folders (no system privacy prompt per folder listed). A folder where media doesn't belong SHALL carry a warning in plain words, as SHALL the listed folder itself: the disk's root, the system's own folders (macOS `/System`, `/Library`, `/usr`…, Windows' system and program folders, Linux `/usr`, `/etc`, `/proc`…) and anything inside them, the apps' settings folders in the home (`~/Library`, `AppData`, `~/.config`), and Lithium's data folder. Such a folder SHALL look and choose like any other; while browsing inside one (the disk's root aside) and once one is chosen, a message above the folder picker SHALL say it isn't a good place for media, and why. Without `path` it SHALL list the server user's home directory. A path that is not an existing, readable directory SHALL respond `400`. The library dialog's picker SHALL also browse the server's network shares (see `smb-shares`), through a choice between this server's folders and a share.

#### Scenario: Browse to a folder
- **WHEN** an admin requests `/api/v1/filesystem?path=/media`
- **THEN** the response lists the subdirectories of `/media` and the parent `/`

#### Scenario: A folder the server can't read
- **WHEN** an admin browses a folder holding `Locked`, which the server's user has no permission to read
- **THEN** `Locked` is listed with its reason; in the picker it is greyed out, can't be opened or chosen, and an info button shows the reason on hover or focus

#### Scenario: A system folder chosen anyway
- **WHEN** an admin chooses `/usr` in the folder picker
- **THEN** it is added, and a message says "“usr” isn’t a good place for media" with the reason; removing the folder removes the message
