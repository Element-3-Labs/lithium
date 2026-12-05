# Proposal

## Why
The server needs FFmpeg and ffprobe for media information, conversions, offline copies, subtitles and pictures, and today it finds them on the system PATH: people have to install FFmpeg themselves. Lithium is FSL-1.1-ALv2, so the FFmpeg it ships must be an LGPL build (no x264/x265), run as a separate program.

## What Changes
- **The server finds FFmpeg in this order:**
  1. the path configured (`--ffmpeg` / `--ffprobe`, environment, config file);
  2. a copy bundled next to its own executable;
  3. a copy it downloaded before (in its data folder);
  4. the system PATH.
- **When none works, the server downloads it** on first start: the build for its platform, from Lithium's releases, checked against a SHA-256 pinned in the code, into its data folder. Without a network, or for a platform with no build, it starts anyway and says FFmpeg is missing.
- **A build script makes Lithium's LGPL FFmpeg** (`ffmpeg` and `ffprobe`) for the host platform: no GPL parts; hardware encoders (VideoToolbox on macOS; VAAPI and NVENC on Linux when their headers are there); native AAC, FLAC and Opus. It writes the desktop app's sidecars and the gzip files releases carry.
- **The desktop app bundles** `ffmpeg` and `ffprobe` next to its server, with FFmpeg's license and source notice.
- **The license notice** (LGPL-2.1, the FFmpeg version, the source URL and the configure flags) ships with every bundle.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `server-runtime`: how FFmpeg and ffprobe are found, and obtained when missing.

## Non-goals
- GPL encoders (x264, x265) in any bundle: people who want them point `--ffmpeg` at their own build.
- Windows builds from source: Windows gets a redistributed LGPL build until CI builds one.
