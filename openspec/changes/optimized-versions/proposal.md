## Why
A 4K HEVC film or an MPEG-2 recording has to be converted live for a phone, a browser or a remote viewer on a slow link. That takes server CPU at the moment someone watches, and a NAS may not keep up. Plex's Optimized Versions converts such files ahead of time.

## What Changes
- Admins ask for a title's optimized version from its "⋯" (Optimize for phones, Optimize for TVs; a show or a season covers its episodes), or keep a whole movie or show library optimized from the server's Settings → Optimized versions page, where versions are listed with their state and size and can be removed.
- A background job makes them one at a time with the existing FFmpeg pipeline: H.264 and AAC in MP4, 720p at 4 Mb/s for phones, 1080p at 8 Mb/s for TVs, every audio track kept. It pauses while something plays (FFmpeg is suspended on macOS and Linux) and from the Jobs page. A file that already plays everywhere is marked "not needed"; a changed file is made again.
- When playback would convert a file's video, the server plays a ready version instead (direct or repackaged), the TV one first. Subtitles still come from the library file, and the app sees the file's own tracks. This covers every app, and friends on linked servers.
- Apple TV has no server administration, so the controls are in the web app (and the desktop apps built on it); playback on the Apple TV benefits like every app.

## Impact
- Migration `0099_optimized.sql` (`libraries.optimize`, `optimized_versions`).
- `src/optimized.rs` (new: job, `for_playback`), `api/optimized.rs` (new), `api/stream.rs` (the swap), `playback/session.rs` (`original` for subtitles), `jobs.rs` (`paused`).
- Web: `settings/optimized.tsx`, the title menu, the server settings links.
- Not covered: DLNA casting and the Jellyfin and Subsonic APIs start their own sessions and still convert live; on Windows a running conversion isn't suspended while something plays.
