## ADDED Requirements

### Requirement: Share folder addresses
A library folder SHALL be either an absolute local path or a share address `smb://<host>[:<port>]/<share>[/<path>]`, where the host is a name or IP address and the port defaults to 445. The server SHALL normalise the address: `/` separators, no trailing slash, the share name kept as written. An address that can't be parsed SHALL be refused with `400`, naming it. Only SMB 2 and 3 SHALL be used; SMB 1 is never offered.

#### Scenario: Port and path
- **WHEN** an admin adds the folder `smb://nas.local:4450/media/Movies/`
- **THEN** the folder is stored as `smb://nas.local:4450/media/Movies`

#### Scenario: Not an address
- **WHEN** an admin adds the folder `smb://`
- **THEN** the server responds `400` naming `smb://`

### Requirement: Share credentials
A share folder SHALL take a username, a password and an optional domain, plus an "allow guest" choice (off by default) for shares without an account.

The password SHALL be:
- stored encrypted with a key kept in the server's data folder (created on first use, readable by the server's user only);
- never returned by any response: a folder reports `password_set` instead;
- replaced only by sending a new one. Leaving it out keeps the stored one.

When the key is missing or the stored password can't be decrypted, the folder SHALL be reported as needing its password again, and nothing SHALL be logged in plain text.

#### Scenario: Password stays private
- **WHEN** an admin reads a library whose share folder has a password
- **THEN** the folder shows its address, username and `password_set: true`, and no password

#### Scenario: Edit without retyping
- **WHEN** an admin renames a library without sending the folder's password
- **THEN** the stored password still works

#### Scenario: Key lost
- **WHEN** the server's key file is deleted and the server restarts
- **THEN** the share folder says it needs its password again, and its items are kept

### Requirement: Test connection
`POST /api/v1/libraries/test-folder` (admins only) SHALL try a folder with the given credentials, or with the stored ones for an existing folder, within 10 seconds, and answer one of:
- reachable, with the number of entries at its root;
- or a reason: the server can't be found, the connection was refused, the sign-in failed, the share or path doesn't exist, access was denied, or it didn't answer in time.

It SHALL never store anything.

#### Scenario: Wrong password
- **WHEN** an admin tests a share with a wrong password
- **THEN** the answer says the sign-in failed, and nothing is saved

#### Scenario: Silent server
- **WHEN** the host accepts the connection but never answers
- **THEN** the answer says it didn't answer in time, within 10 seconds

### Requirement: Browsing a share
The folder picker SHALL browse inside a share given its address and credentials (typed in, or stored for an existing folder): the subfolders of a path, without hidden ones, plus the parent, stopping at the share root. It SHALL also list the shares a server offers once signed in. It SHALL answer in at most 10 seconds, or give the reason it couldn't, like Test connection.

#### Scenario: Pick a folder inside a share
- **WHEN** an admin browses `smb://nas.local/media` with valid credentials
- **THEN** the response lists its subfolders and no parent above the share

### Requirement: Calls to a share never hang
Every call the server makes to a share SHALL give up after a deadline: 10 seconds to connect, and 30 seconds of silence while waiting for an answer, so a NAS spinning up its disks still works. After a dropped connection, the next call SHALL reconnect once before failing.

A failure SHALL surface as an error, never as a stuck request: a scan marks the folder offline, and playback ends with an error. Each share and set of credentials SHALL share one connection, with at most 16 files open for reading at once; further reads wait for a free one.

#### Scenario: NAS stops answering during playback
- **WHEN** the share stops answering while a movie plays from it
- **THEN** the player gets an error within about 30 seconds, and other users and pages keep working

#### Scenario: NAS comes back
- **WHEN** the share answers again after an outage
- **THEN** the next scan or playback reconnects without a server restart

### Requirement: Share folders are read-only for now
The server SHALL NOT create, change, move or delete anything on a share folder. For share folders:
- organizing files SHALL be unavailable, and organize requests SHALL be refused with `409` saying the folder is a network share;
- a finished download SHALL NOT be imported into a library whose only folders are shares; the download keeps its files where it is, and says why;
- artwork and info files SHALL be stored in the server's own artwork storage, never written next to the media.

The library dialog SHALL say that Lithium only reads network shares for now.

#### Scenario: Organize a share library
- **WHEN** an admin asks to organize a library whose folder is a share
- **THEN** the server responds `409` explaining that network shares are read-only for now, and no file on the share changes
