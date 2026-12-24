## ADDED Requirements

### Requirement: Full-screen player membrane cover
The full-screen music player SHALL offer a switch labelled "React to the music" at the bottom right of the playing song's cover. On a device with a pointer, the switch SHALL show while the pointer is over the cover or the switch has keyboard or D-pad focus. On a touch screen it SHALL always show. It SHALL be off by default and remembered on that device.

While the switch is on and the song plays, the cover SHALL scale with the song's bass like a loudspeaker membrane: it pushes out on bass hits and springs back, with no visible jitter, and it SHALL stay within a few percent of its size. Turning the switch on or off, pausing and resuming SHALL ease the motion in or out instead of snapping. A paused song's cover SHALL rest at its normal size.

The switch SHALL show only for music tracks, and only where the playing song can be listened to on this device. It SHALL NOT show for videos or other audio, while controlling another device's playback, or when this device cannot analyse the song.

Turning the switch on or off SHALL NOT change what is heard: the equalizer, volume leveling, volume, crossfade and the song's streaming SHALL behave exactly as with the switch off.

#### Scenario: Turning it on
- **WHEN** someone hovers the cover of a playing song and turns on "React to the music"
- **THEN** the cover starts to pulse with the bass, easing into the motion

#### Scenario: Pausing
- **WHEN** the song is paused with the switch on
- **THEN** the cover settles back to its normal size without snapping

#### Scenario: Remembered
- **WHEN** someone turns the switch on and reopens the app on the same device
- **THEN** the switch is still on

#### Scenario: Keyboard and remote
- **WHEN** someone moves focus with the keyboard or a remote to the cover's switch
- **THEN** the switch shows and Enter or OK toggles it

#### Scenario: Playback unchanged
- **WHEN** the equalizer is on and someone turns on "React to the music"
- **THEN** the song keeps playing without a gap, with the same equalizer, volume and leveling

#### Scenario: Not music
- **WHEN** the player plays something other than a music track, or controls another device
- **THEN** no switch shows on the cover
