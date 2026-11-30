# tv-apps Specification

## Purpose
The TV and console apps: thin platform shells that run the web UI build, and the Apple TV app that mirrors it natively.

## Requirements

### Requirement: One web UI on every web-capable platform
Android TV, Google TV, Fire TV, Samsung (Tizen), LG (webOS) and Xbox SHALL run the web UI build inside a thin platform app. The shell's own code SHALL be limited to:
- starting the web UI;
- mapping the remote's keys (arrows, select, back, play/pause);
- bridging native playback where the platform's web player can't play what the device can.

#### Scenario: Same screens
- **WHEN** a person opens a library on Android TV and in a browser in TV mode
- **THEN** they see the same screens, labels and navigation

#### Scenario: Back button
- **WHEN** a person presses the remote's Back key on a detail page
- **THEN** the app goes back one level, and exits only from the home screen

### Requirement: TV mode in app shells
In a TV app shell, the web UI SHALL start in TV mode (10-foot layout, D-pad navigation, visible focus) without any URL parameter.

#### Scenario: D-pad from launch
- **WHEN** the Fire TV app starts
- **THEN** the first focusable element is focused, and every screen works with the remote alone

### Requirement: Native playback on Android
On Android TV and Fire TV, video SHALL play in a native player (ExoPlayer) above the web UI:
- it SHALL report the device's real codec and HDR capabilities to the server;
- it SHALL start at the saved position and report progress;
- it SHALL return to the web UI when playback ends or Back is pressed.

#### Scenario: HEVC HDR on a 4K stick
- **WHEN** a Chromecast with Google TV plays a 4K HEVC HDR10 film
- **THEN** the server's decision is `direct` and the film plays without conversion

### Requirement: Apple TV app mirrors the web UI
The Apple TV app SHALL be a native app (no web view exists on tvOS). It SHALL use the same shared logic package as the web UI (API access, playback capabilities, formatting) and the same design tokens. Its screens SHALL match the web UI's TV mode in structure, labels and navigation.

#### Scenario: Same labels
- **WHEN** a feature's button reads "Play from beginning" in the web UI
- **THEN** the Apple TV app shows the same label in the same place
