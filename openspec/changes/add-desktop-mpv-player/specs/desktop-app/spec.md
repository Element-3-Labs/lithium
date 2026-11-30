# Spec Delta

## ADDED Requirements

### Requirement: Native player
The desktop app SHALL play video with a native player (libmpv) drawn inside the app window, under the app's own controls. When the native player cannot start, the app SHALL fall back to the web view's player and keep working.

#### Scenario: MKV with DTS plays directly
- **WHEN** a person plays an HEVC MKV with DTS 5.1 audio on desktop
- **THEN** the server's playback decision is `direct` and the native player plays the original file

#### Scenario: Native player missing
- **WHEN** libmpv cannot be loaded on this computer
- **THEN** the app plays through the web view's player, and the server remuxes or converts as needed

#### Scenario: Leaving the player
- **WHEN** the person goes back from the player
- **THEN** playback stops, the video surface is removed, and the progress is saved

### Requirement: Desktop playback capabilities
With the native player, the desktop app SHALL report: containers mkv, mp4, m4v, mov, webm, ts; video codecs h264, hevc, vp9, av1; audio codecs aac, ac3, eac3, dts, truehd, flac, opus, mp3, vorbis; HLS support; up to 2160 lines; up to 8 audio channels; and HDR only when the current display supports HDR. Without it, the app SHALL report what the web view plays, as before.

#### Scenario: SDR display
- **WHEN** the display does not support HDR
- **THEN** the app reports no HDR support and the server tone-maps HDR files

### Requirement: Playback settings
The desktop app SHALL have a Playback section in Settings, usable with keyboard and D-pad alone. The audio passthrough and refresh-rate matching settings SHALL be shown only when the account's Advanced switch is on, SHALL default to off, and SHALL be saved on this computer only.

#### Scenario: Defaults
- **WHEN** a person with Advanced off opens Settings on the desktop app
- **THEN** both expert settings are hidden, and turning Advanced on shows them, both off

### Requirement: Audio passthrough
When audio passthrough is on, the native player SHALL send AC3, E-AC3, TrueHD (incl. Atmos) and DTS (incl. DTS-HD) audio to the audio output undecoded. Other codecs SHALL be decoded as usual.

#### Scenario: Atmos to a receiver
- **WHEN** passthrough is on and a TrueHD Atmos track plays
- **THEN** the audio output receives the TrueHD bitstream undecoded

#### Scenario: Passthrough off
- **WHEN** passthrough is off and a DTS track plays
- **THEN** the player decodes it to PCM

### Requirement: Refresh-rate matching
When refresh-rate matching is on, the desktop app SHALL switch the display showing the player to the mode with the same resolution whose refresh rate best matches the video's frame rate (an exact match, then an integer multiple), and SHALL restore the previous mode when playback ends, the player closes, or the app quits. When no mode matches, or the system does not allow switching (for example Linux Wayland), it SHALL leave the display unchanged and play normally.

#### Scenario: 23.976 fps film
- **WHEN** matching is on and a 23.976 fps film plays on a display that offers 23.976 Hz
- **THEN** the display switches to 23.976 Hz, and back to its previous rate when the person leaves the player

#### Scenario: App quits during playback
- **WHEN** the app quits while the display mode is switched
- **THEN** the previous display mode is restored

#### Scenario: Unsupported system
- **WHEN** matching is on under Linux Wayland
- **THEN** the video plays at the current refresh rate with no error
