# Proposal

## Why
People want to keep a copy of what they watch or listen to: a movie for a flight, an album for a phone, a season for a laptop without network. Today Lithium only streams. Each server's owner must decide whether their media may leave the server at all, and for whom: the household usually yes, friends usually not. This serves the client-app goals (PRD §8) and the owner's control over sharing (friend invites, user management).

## What Changes
- **The server switch:** "Allow people to download media", on the server settings page (admins). **Off by default.**
- **Per person:**
  - Each account gets "Can download media", set by admins.
  - Local accounts are allowed by default (so turning the server switch on lets the household download); friends' (remote) accounts are not, unless allowed one by one.
  - The server switch overrides everyone: off means nobody downloads.
- **Downloading:**
  - A movie, episode or track downloads as its **original file**.
  - A show, season, artist or album downloads as **one ZIP** of all its titles the person can see (age limit and library access apply), streamed by the server without compression, in folders (`Show/Season 01/…`, `Artist/Album/…`).
  - Downloads go through a short-lived link that authorizes itself, so every app can hand it to the browser.
- **Web UI:**
  - A **Download** button on title pages (with the size), and on track and episode rows, shown only to people who can download. Not shown on TVs.
  - The switch on the server settings page, and the per-person switch in the user dialog.
- **Desktop app:** the download opens in the default browser, which saves it.

## Capabilities

### New Capabilities
- `media-downloads`: the server switch, the per-person permission, the download link and file or ZIP endpoints, and the UI to download and to control it.

### Modified Capabilities
None. The user dialog and the server settings page gain a control each; account fields and server settings are specified per capability, as `requests` and the age limit are.

## Non-goals
- Offline playback inside Lithium's apps (a downloads library, sync of progress, expiry).
- Converted or smaller downloads (only original files).
- Resuming a ZIP download (single files resume, through byte ranges).
- Downloads on TV apps (Apple TV, Android TV, Samsung, LG, Xbox).
- Limits on download speed, count or size.

## Impact
- **Server:**
  - a migration (`users.downloads`, and the `media_downloads` setting);
  - `auth.rs` (`User.downloads`, `User.can_download`);
  - `api/users.rs` (`PATCH` field) and `api/server_settings.rs` (the switch);
  - a new `api/media_downloads.rs` (link and download endpoints) and a small streamed ZIP writer;
  - `crc32fast`, already in the build, becomes a direct dependency.
- **Web:** the Download button on the title page and the track and episode rows, `UserDialog`, and `settings/server.tsx`.
- **Desktop:** a small `open_download` command that opens the link in the default browser.
- **Tests:** a new `tests/it/media_downloads.rs` module, ZIP unit tests, web unit tests, and e2e `downloads.mjs`.
