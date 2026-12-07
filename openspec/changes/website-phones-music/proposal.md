## Why

An audit of the website against what the app does found gaps. Phones aren't mentioned anywhere. Backups are only in the docs. No guide covers music. Nothing explains how to put the server behind a reverse proxy, which is how most people reach it from outside today. And the compare page claims device remote access, which the apps don't use yet.

## What Changes

- **Apps page:**
  - a new "On your phone" section;
  - the lead names phones;
  - the tray section notes that typing searches for a song to add.
- **Server page:**
  - a new "Backups that run themselves" section;
  - "Yours alone" no longer says to copy three files by hand.
- **Music page:** Space plays or pauses from any page.
- **Compare page:**
  - new rows for "Use it from a phone" and "Play music full screen, with synced lyrics and a sleep timer";
  - "Remote access without setup" becomes "Servers that find each other", since today only servers use it.
- **Docs:**
  - new "Listening to music" guide: the music bar and full player, keys and gestures, the queue, the sleep timer, lyrics files and the LRC format, crossfade, the equalizer and album colours;
  - new "Lithium on your phone" guide: opening it in the browser, adding it to the home screen, the phone layout, and server pages on phones;
  - "Behind a reverse proxy" in Networking: Caddy, nginx and Nginx Proxy Manager, plus troubleshooting for 502 errors, live updates that don't arrive, and uploads that fail;
  - links to the new guides from the overview and Away from home.

## Capabilities

### New Capabilities

### Modified Capabilities
- `website`: phones, backups, music and reverse-proxy coverage.

## Impact

Changes only `apps/site`:
- `src/content/features/{apps,server}.yaml`
- `src/content/media/music.yaml`
- `src/pages/compare.astro`
- `src/content/docs/{music,phone}.md` (new)
- `src/content/docs/{networking,away-from-home,index}.md`
