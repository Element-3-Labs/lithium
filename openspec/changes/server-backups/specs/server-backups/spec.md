# Spec Delta

## Purpose

Lets the people who manage a server (owner and admins) save everything a server needs except its media, on a schedule and to a place they choose, and restore a whole server from one backup, on the same machine or on a new one.

## ADDED Requirements

### Requirement: What a backup holds
A backup SHALL be one zip file named `lithium-backup-<server name>-<date and time>.zip`. It SHALL always contain:
- a consistent copy of the database, taken while the server runs;
- the server identity key;
- the secrets key;
- the config file, if one exists;
- a manifest with:
  - the format version, the server version and the database schema version;
  - the server id and name, and the creation time;
  - each file's size and SHA-256;
  - the data folder it came from, and the library folder paths.

Optional parts, each switched on or off in the backup settings:

| Part | Default |
|---|---|
| downloaded subtitles | on |
| torrent resume state | on |
| artwork | off |
| preview thumbnails | off |
| watch history | on |

A backup SHALL NOT contain media, downloads or caches.

#### Scenario: Backup while the server is in use
- **WHEN** a backup runs while people stream and the library scans
- **THEN** the database in the backup opens and passes an integrity check, and the server keeps serving

#### Scenario: Watch history left out
- **WHEN** watch history is switched off and a backup runs
- **THEN** the backup's database has no plays, watch progress or ratings, and everything else is intact

#### Scenario: Media never included
- **WHEN** a backup runs on a server with a downloads folder and transcode cache
- **THEN** the archive contains neither

### Requirement: Backup password
The owner MAY set a backup password. While it is set, every entry of every new backup SHALL be AES-256 encrypted, in a format standard zip tools such as 7-Zip open. The server SHALL keep the password sealed with its secrets key and SHALL never return it to a client. The settings page SHALL say that the password is needed to restore the backup anywhere else.

#### Scenario: Encrypted backup
- **WHEN** a password is set and a backup runs
- **THEN** the archive's entries cannot be read without the password, and the backup list marks it encrypted

#### Scenario: Wrong password
- **WHEN** someone inspects or restores an encrypted backup with a wrong password
- **THEN** the server refuses with "Wrong password" and changes nothing

### Requirement: Backup destinations
Backups SHALL be written to one destination chosen in the settings. The kinds are:
- a local folder or an SMB share folder;
- S3-compatible storage (endpoint, region, bucket, prefix, access key);
- WebDAV (URL, user, password);
- SFTP (host, port, user, password or private key, folder).

Destination secrets SHALL be stored sealed and never returned to a client. A "Test" action SHALL check that the server can write to and list the destination. A backup SHALL appear under its final name only once it is complete.

The default destination SHALL be the folder `backups` inside the data folder. The settings page SHALL recommend another disk or a share.

#### Scenario: Test a destination
- **WHEN** the owner tests an SFTP destination with a wrong password
- **THEN** the test fails with the server's reason and the settings are not changed by the test

#### Scenario: Interrupted upload
- **WHEN** the network drops while a backup is copied to a share
- **THEN** no file with a backup's final name is left at the destination and the run is marked failed

### Requirement: Download a backup
Any backup listed at the destination SHALL be downloadable through the browser, with a link that works for 10 minutes and needs no other sign-in.

#### Scenario: Download from S3
- **WHEN** the owner clicks Download on a backup stored in S3
- **THEN** the browser saves the zip under its backup name

### Requirement: Schedule and retention
The schedule SHALL be off, daily or weekly (on a chosen weekday), at a chosen hour of the server's local time. The default SHALL be daily at 03:00, keeping 7. A scheduled backup SHALL run at most once per due time, including across restarts. A backup that was missed while the server was off SHALL run once, soon after start.

After each successful backup, the oldest backups past the number to keep SHALL be deleted from the destination. Only backups whose manifest names this server are counted or deleted. "Back up now" SHALL run a backup at any time. Every backup run SHALL be a job on the Activity page and can be cancelled there.

#### Scenario: Keep the last 7
- **WHEN** the 8th daily backup of this server succeeds
- **THEN** the oldest of this server's backups is deleted, and another server's backups in the same folder are untouched

#### Scenario: Missed while off
- **WHEN** the server was off at 03:00 and starts at 09:00
- **THEN** one backup runs shortly after start, and the next is due the following day at 03:00

### Requirement: Verify a backup
"Verify" SHALL check a backup without restoring it:
- every file's hash matches the manifest;
- the database passes an integrity check;
- its schema is not newer than this server's.

It SHALL report "Backup OK" or the first problem found.

#### Scenario: Corrupted archive
- **WHEN** the owner verifies a backup whose database file was damaged
- **THEN** the result names the damaged file and the backup is not deleted

### Requirement: Backup failure notifications
A failed backup run SHALL send the admin "server problem" notification with its reason. When no backup has succeeded for three times the schedule's interval, the server SHALL send that notification at most once a day.

#### Scenario: Destination unreachable
- **WHEN** the scheduled backup cannot reach its SMB share
- **THEN** the owners get "Backup failed" with the share's error, and the Backups page shows the failure as the last run

### Requirement: Restore a whole server
An owner or admin SHALL be able to restore a backup from Settings → Backups. A server with no owner yet SHALL offer the same restore on its setup screen. The backup can come from:
- the destination's list;
- a file uploaded from the browser (streamed to disk, refused when free space is too low);
- a file in a folder or share the server can read.

Restoring SHALL go in this order:
1. **Inspect:**
   - unpack and check the backup;
   - refuse a backup whose schema is newer than this server's ("Update this server to X first");
   - show the server name, date, version and the parts inside.
2. **Remap:** list each library folder and whether it exists on this machine. Each missing folder can be pointed at a new local or share folder.
3. **Confirm:** name what will be replaced, and warn that the old server must be turned off, because both would use the same identity.
4. **Apply:**
   - rewrite every stored path under a remapped folder, and every stored path under the old data folder;
   - stage the files;
   - restart the server.

After the restart, the server SHALL have the backup's server id, identity, accounts and sign-ins, libraries, settings, watch history, playlists and stored passwords. The files it replaced SHALL be kept in a dated `before-restore` folder in the data folder.

#### Scenario: Move to a new computer
- **WHEN** a backup from a Mac whose library was `/Volumes/Media/Movies` is restored on a new server, with that folder remapped to `/srv/media/movies`
- **THEN** after the restart:
  - the library and its files point at `/srv/media/movies`, with no rescan or re-match;
  - users sign in with their passwords;
  - the apps already signed in stay signed in;
  - stored share passwords still work.

#### Scenario: Newer backup refused
- **WHEN** a backup made by a newer server version is inspected
- **THEN** restore is refused with the version to update to, and nothing is staged

#### Scenario: Restore on a server in use
- **WHEN** an owner restores last week's backup from Settings → Backups
- **THEN** the server restarts with last week's data, and the current files are kept in a `before-restore` folder

### Requirement: Backup before upgrades
When a new server version is about to migrate an existing database, it SHALL first save a copy of the database and both keys in `backups/` inside the data folder, named after the version, and keep the last 3 such copies.

#### Scenario: Upgrade with a migration
- **WHEN** a server starts on a version that adds a migration to an existing database
- **THEN** a `before-<version>` copy exists in the backups folder before the migration runs

#### Scenario: No migration
- **WHEN** the server restarts on the same version
- **THEN** no copy is made

### Requirement: Backups settings page
The server settings SHALL have a Backups page, for the people who manage the server: its owner and admins, signed in on a device (not with an API token). Every option SHALL work with no setup. The page SHALL show:
- the last run (time, size, result) and the next one, with "Back up now";
- what is always saved, and the optional parts with their sizes;
- the destination, its fields and Test;
- the schedule and how many backups to keep;
- the password;
- the backups at the destination, each with Download, Verify, Restore and Delete.

Every action SHALL work with a keyboard or a D-pad alone.

#### Scenario: First visit
- **WHEN** an owner opens Backups on a new server
- **THEN** the page shows daily backups at 03:00 into the data folder, keeping 7, with a note recommending another disk, and focus lands on "Back up now"
