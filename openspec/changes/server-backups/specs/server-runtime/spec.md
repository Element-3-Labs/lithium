# Spec Delta

## ADDED Requirements

### Requirement: Restart request
The server SHALL exit with code 75 after a graceful shutdown when it needs to be started again, for example to finish a restore. When it runs in a terminal with no supervisor, it SHALL log "Restore ready: start the server again to finish".

#### Scenario: Restore asks for a restart
- **WHEN** a restore is applied
- **THEN** the server drains and exits with code 75

### Requirement: Finish a staged restore at start
At start, before opening the database, the server SHALL finish a staged restore if one is ready:
- move the current database, keys, config, subtitles, torrent state and artwork into a dated `before-restore` folder;
- move the staged files into place;
- then migrate the database as usual.

If any step fails, the server SHALL put the previous files back, log why, and start with them.

#### Scenario: Staged restore
- **WHEN** the server starts with a restore ready
- **THEN** it runs with the restored data, and the previous files are in `before-restore-<date>`

#### Scenario: Failed swap
- **WHEN** moving the staged files fails halfway
- **THEN** the previous files are back in place, the error is logged, and the server starts with its previous data

### Requirement: Snapshot before migrating
Before migrating an existing database to a newer schema, the server SHALL save a consistent copy of it, with the identity and secrets keys, into `backups/before-<version>-<date>` in the data folder. It SHALL keep the last 3 such copies. If the copy fails, the server SHALL NOT migrate, and SHALL stop with an explicit error.

#### Scenario: Copy fails
- **WHEN** the disk is full and the pre-migration copy cannot be written
- **THEN** the server stops with "Can't save a copy of the database before upgrading: <reason>", and the database is unchanged
