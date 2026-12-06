# Proposal

## Why

People want to know what starts playing and what finished without looking at the app: a new song, a movie starting, a finished download, new titles in a library, a request that became available. Nothing reached the system's notifications.

## What Changes

- **System notifications** (the desktop app through Tauri's notification plugin, browsers through the Notification API) for four groups:
  - Playback: a new song or video;
  - Downloads: finished or failed (admins);
  - Library: new titles after a scan;
  - Requests and casting: your request accepted or available, casting started or stopped, a title sent here.
- **Settings → Account → Notifications**, per device: off until turned on (asks the system's permission), shown when Lithium isn't in front or always, and a switch per group. Hidden on TVs.
- A new song replaces the previous song's notification where the system allows.
