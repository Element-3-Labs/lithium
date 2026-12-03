## Why
People want to shape how music sounds: one equalizer for all music, ready-made presets (Rock, Dance…), and a preset per music style that applies by itself when a song of that style plays. Genres were missing for almost all music (only from MusicBrainz), so styles had nothing to match.

## What Changes
- A 10-band equalizer with a preamp, kept in the account (it follows the person to every device), off by default.
- 14 built-in presets, a curve of one's own, and presets saved under a name.
- Rules by music style: a genre and a preset; the first that matches a song's genres wins.
- The server reads the genre tag of every track (in the background, once, then each new one); an album without genres takes its tracks'.
- Settings → Equalizer card. Music in the app plays through it (Web Audio); with it on, Safari's native HLS is avoided (it would go silent).

## Impact
- Server: migration 0053 (`users.equalizer`, `items.genre_pending`), `library/genres.rs`, `GET/PUT /me/equalizer`, `GET /music/genres`.
- Web: `lib/equalizer.ts`, `components/EqualizerCard.tsx`, MediaPlayer (the curve), audioPool (wake the audio context), Default layout (load at start).
- Not covered: casting, the Android and Apple TV apps' own players, videos.
