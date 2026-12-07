## ADDED Requirements

### Requirement: Backups in the app
The app SHALL have a Backups tab. While the server runs it SHALL show:
- the last backup (when, and whether it worked or why it failed), the next one, and where backups go;
- **Back up now**, and **Change backup settings**, which opens the web app's backup settings;
- the backups, newest first, each with its date and size, **Verify**, **Restore…** and **Delete**, which asks first.

When backups go to a folder on this computer, the tab SHALL offer to open it. It SHALL let the person choose another folder on this computer (or go back to the default one): the server checks it can write, list and delete there first, and nothing changes when it can't. **Restore from a file…** SHALL restore a backup `.zip` picked on this computer.

Restoring SHALL:
1. ask for the password of an encrypted backup;
2. show the backup's server, date and version, and that it replaces this server;
3. offer a new place for each library folder this computer can't reach;
4. **Restore and restart**: the server restarts with the backup, and the app shows it coming back.

While the server is stopped, the tab SHALL say that backups need the server and offer **Start**.

#### Scenario: Back up now
- **WHEN** the person clicks Back up now
- **THEN** a backup is made, and the list and the last backup show it

#### Scenario: Restore an encrypted backup
- **WHEN** the person restores an encrypted backup and enters its password
- **THEN** the app shows what the backup holds, then restarts the server with it

#### Scenario: Another folder
- **WHEN** the person chooses another folder for backups
- **THEN** the server checks it, the next backups go there, and the list shows the backups in it

#### Scenario: Server stopped
- **WHEN** the server is stopped and the person opens Backups
- **THEN** the tab says backups need the server running and offers Start
