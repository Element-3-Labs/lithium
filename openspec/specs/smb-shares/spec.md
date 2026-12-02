# smb-shares Specification

## Purpose
TBD - created by archiving change smb-libraries. Update Purpose after archive.

## Requirements

### Requirement: Network shares list
Admins SHALL manage the server's network shares through `/api/v1/network-shares` (list, add, change, remove) and a "Network shares" page in the server settings. A share SHALL have an address `smb://<host>[:<port>]/<share>` (the port defaults to 445), a username, a password and an optional domain and name (the name defaults to `host/share`). Only SMB 2 and 3 SHALL be used.

The server SHALL:
- normalise addresses (`/` separators, no trailing slash, the host in lower case, the share name kept as written, the default port left out) and refuse one that can't be parsed, or that names a folder inside the share, with `400` naming it;
- add or change a share's address or sign-in only after signing in to it succeeded, else answer `400` with the reason;
- refuse a second share with the same address with `409`;
- refuse removing a share that library folders use with `409` naming them;
- after a share's sign-in or address changes, reconnect every library on it with the new details, and move its library folders to a new address (keeping their items).

Users without an admin role SHALL get `403`.

#### Scenario: Port and trailing slash
- **WHEN** an admin adds the share `smb://NAS.local:4450/media/`
- **THEN** it is stored as `smb://nas.local:4450/media`

#### Scenario: Not an address
- **WHEN** an admin adds the share `smb://`
- **THEN** the server responds `400` naming `smb://`

#### Scenario: Share in use
- **WHEN** an admin removes a share a Movies library has a folder on
- **THEN** the server responds `409` naming that folder, and the share stays

### Requirement: Share credentials
The password SHALL be:
- stored encrypted with a key kept in the server's data folder (created on first use, readable by the server's user only);
- never returned by any response: a share reports `password_set` instead;
- replaced only by sending a new one. Leaving it out keeps the stored one; an empty one removes it.

When the key is missing or the stored password can't be decrypted, the share SHALL be reported as needing its password again, and nothing SHALL be logged in plain text.

#### Scenario: Password stays private
- **WHEN** an admin lists the network shares
- **THEN** each shows its address, username and `password_set: true`, and no password

#### Scenario: Edit without retyping
- **WHEN** an admin renames a share without sending its password
- **THEN** the stored password still works

#### Scenario: Key lost
- **WHEN** the server's key file is deleted and the server restarts
- **THEN** the share needs its password again, and the library items on it are kept

### Requirement: Test connection
`POST /api/v1/network-shares/test` (admins only) SHALL try an address with the given sign-in, or a stored share's when its id is given and the password left out, within 10 seconds, and answer one of:
- reachable, with the number of entries at the share's (or folder's) root;
- for an address naming only a server: reachable, with the shares it offers;
- or a reason: the server can't be found, the connection was refused, the sign-in failed, the share or folder doesn't exist, access was denied, or it didn't answer in time.

It SHALL never store anything.

#### Scenario: Wrong password
- **WHEN** an admin tests a share with a wrong password
- **THEN** the answer says the sign-in failed, and nothing is saved

#### Scenario: A server's shares
- **WHEN** an admin tests `smb://nas.local` with valid credentials
- **THEN** the answer lists the server's shares

### Requirement: Browsing a share
`GET /api/v1/network-shares/{id}/folders?path=` (admins only) SHALL list the subfolders of a folder in a stored share (a path inside it, or its full address), without hidden ones, plus the parent, stopping at the share's root, within 10 seconds or with the reason it couldn't. A path climbing out of the share SHALL be refused with `400`. The library dialog's folder picker SHALL offer "This server's folders" or any listed share.

#### Scenario: Pick a folder inside a share
- **WHEN** an admin browses the root of `smb://nas.local/media`
- **THEN** the response lists its subfolders with their full addresses, and no parent

### Requirement: Calls to a share never hang
Every call the server makes to a share SHALL give up after a deadline: 10 seconds to connect, and 30 seconds of silence while waiting for an answer, so a NAS spinning up its disks still works. After a dropped connection, the next call SHALL reconnect once before failing.

A failure SHALL surface as an error, never as a stuck request: a scan marks the folder offline, a write fails leaving the final name as it was, and playback ends with an error. Each share SHALL use one connection, with at most 16 files open for reading at once; further reads wait for a free one.

#### Scenario: NAS stops answering during a scan
- **WHEN** the share stops answering while its library is scanned
- **THEN** the scan ends within about a minute, the library says it is offline, its items are kept, and the rest of the server keeps answering

#### Scenario: NAS comes back
- **WHEN** the share answers again after an outage
- **THEN** the next scan or playback reconnects without a server restart

### Requirement: Writes to share folders are safe
The server SHALL write to share folders as to local ones, never losing data:
- a finished download imported into a library folder on a share SHALL be copied under a hidden temporary name next to its destination, checked (size), then renamed into place; the download's own file SHALL NOT change, and a failed copy SHALL leave nothing under the final name;
- organizing SHALL move and rename files within a share, refusing an existing target, and SHALL undo like on a local folder;
- artwork and info files written next to the media SHALL go through a temporary name too, and only replace files Lithium wrote and nobody changed.

#### Scenario: Share stops during an import
- **WHEN** the share stops answering while a download is copied onto it
- **THEN** the import fails, no file appears under the final name, and the download's file is kept

#### Scenario: Organize and undo on a share
- **WHEN** an admin organizes a movie library on a share and then undoes the run
- **THEN** the files move into their new names on the share, then back to where they were

### Requirement: Share status
The server SHALL keep, in memory since it started, each network share's status: `online` when its last outcome was an answer, `offline` when its last outcome was a failure to reach it (with why and when), `unknown` when it wasn't used yet, and `checking` while a check runs. Every share operation SHALL update it (an answer such as "no such file" counts as reachable); `POST /api/v1/network-shares/{id}/check` (admins) SHALL sign in, list the share's root within the test deadline, record the outcome and return the share. Shares SHALL be checked once in the background at start without delaying it, and a share just added SHALL count as answered. `GET /api/v1/network-shares` SHALL include each share's `status`, and a change of state SHALL publish `share.status` with the share's id. The Network shares page SHALL show each share's status in words with a dot (never colour alone), the libraries using it, and a Check now button, and SHALL follow the event.

#### Scenario: A share that answers
- **WHEN** an admin checks a share whose server answers
- **THEN** its status is `online` with when it was checked

#### Scenario: A share nobody answers for
- **WHEN** an admin checks a share whose server doesn't answer
- **THEN** its status is `offline` with why it can't be reached

#### Scenario: Not for others
- **WHEN** someone not signed in asks to check a share
- **THEN** the server responds `401`
