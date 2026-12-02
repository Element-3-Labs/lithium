# Spec Delta

## Purpose
Lets a person keep titles and playlists on a device and play them there without a network, with their progress sent to the server once back online.

## ADDED Requirements

### Requirement: Marking a title or playlist offline
A person who may download a title SHALL be able to make a movie, show, season, artist, album, track or playlist available offline on the device they use. Videos SHALL take a quality: original, 1080p or 720p, remembered per device. A show SHALL keep the next 5 unwatched episodes by default, or all of them. Titles the person may not download (rights, library setting, no file on disk) SHALL NOT offer it.

#### Scenario: An album for the plane
- **WHEN** a person marks an album available offline on the desktop app
- **THEN** its tracks download to the app's folder, and the album shows an "Offline" badge once they're all there

### Requirement: Offline manifest
`GET /api/v1/offline/items/{id}` and `GET /api/v1/offline/playlists/{id}` SHALL list the playable leaves the person may download, with the same rules as downloads. Each leaf SHALL carry its item, file, size, version, a download URL that resumes by byte range, and its metadata snapshot. A show's list SHALL follow `keep` (its next unwatched episodes).

#### Scenario: Rights taken away
- **WHEN** an admin turns off downloads for a person who keeps a movie offline
- **THEN** the manifest no longer lists it, and the next sync removes it from the device

### Requirement: Browser-playable copies
For a device whose player can't play a file as it is, the server SHALL prepare a copy once: remuxed into MP4 when its streams fit, else converted at the chosen quality. It SHALL report the copy's progress, share it with other devices asking for the same copy, and remove it after 7 days unused.

#### Scenario: An MKV movie on the desktop app
- **WHEN** a person keeps an H.264 MKV movie offline on the desktop app
- **THEN** the server remuxes it to MP4, the Offline page shows "Preparing" with its progress, then the copy downloads

### Requirement: Sync
While the app is open and a server is reachable, the device SHALL keep each marked title or playlist in line with its manifest: download what is missing or changed (resuming interrupted downloads), delete what left it, and stop with a clear message when the space limit is reached. On Android it SHALL download over Wi-Fi only unless the person allows mobile data.

#### Scenario: A new episode
- **WHEN** a show kept offline gets a new episode on the server
- **THEN** the device downloads it while the app is open, and drops the watched ones beyond the kept count

### Requirement: Playing from the device
A title with a ready copy on the device SHALL play from that copy, online or offline, without a server session. Without any reachable server, the app SHALL say so and open its Offline page, which lists everything kept and plays it.

#### Scenario: In airplane mode
- **WHEN** a person opens the app with no network and plays a movie kept offline
- **THEN** it plays from the device's disk, and seeking works

### Requirement: Progress made offline
Progress and watched marks made without a server SHALL be kept on the device and sent when the server is reachable again. `PUT /api/v1/items/{id}/progress` SHALL accept `played_at` and `played_seconds`, clamped to the past and to the item's length, so history and play time count when they happened.

#### Scenario: Back home
- **WHEN** a person watched 40 minutes of a movie offline and reconnects
- **THEN** the server resumes the movie at 40 minutes, and its history shows the play at the time it happened
