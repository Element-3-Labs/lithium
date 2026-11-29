# Proposal: add-user-profiles

## Why

Accounts have a username, display name and role only. Households expect what Plex and other streaming apps offer:
- a photo on each profile;
- a contact email;
- audio and subtitles in their own language;
- a quick, PIN-protected way to switch profiles on the shared living-room TV without typing passwords with a remote.

Implements part of PRD **FR-15** (per-user language preferences, optional profile switching with a PIN). Kids profiles follow in `add-parental-controls`.

## What Changes

- **Avatar:**
  - Each account can have a photo: uploaded, cropped square and resized by the server, stored in SQLite.
  - Without a photo, the UI shows the initial on a colour taken from the account's uid.
  - Admins can set or remove anyone's photo.
- **Email:** optional and unique. Stored only (no mail is sent yet).
- **Language preferences:**
  - Preferred audio language: the server picks that track when the client doesn't choose one.
  - Subtitles: off, forced only, or always in a preferred language.
- **PIN and profile switching:**
  - A user can set a 4 to 8 digit PIN (with their password).
  - On a signed-in device, `/profiles` lists accounts that can be switched to: accounts with a PIN.
  - Switching checks the PIN and replaces the device's session.
- **Roles stay as they are:** owner, admin (manages the server) and user (sees the libraries an admin grants). Admins can now manage a person's library access from the person, not only from each library.
- **Web UI:**
  - Settings → Account gains photo, email, languages and PIN.
  - Avatars appear in the navigation and on Users.
  - A D-pad friendly profile picker with a PIN pad.

## Non-goals

Sending email, password reset by email, Gravatar or any external avatar service, kids profiles (next change).

## Capabilities

### New Capabilities
- `user-profiles`: avatar, email, language preferences, PIN and profile switching.

### Modified Capabilities
- `streaming`: the playback decision honours the preferred audio language.
