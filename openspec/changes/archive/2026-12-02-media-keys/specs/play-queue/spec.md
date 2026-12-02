## ADDED Requirements

### Requirement: System media keys and controls
While something plays on this device, the keyboard's media keys, headphone buttons and the system's media controls SHALL play, pause, seek, and go to the next or previous item in the queue, and the system's Now Playing SHALL show its title, its artist or show line, and its artwork. Next and previous SHALL be unavailable at the queue's ends. A per-device setting, on by default, SHALL turn this off, leaving those keys to other apps.

#### Scenario: Pausing with a media key
- **WHEN** music plays in the bar and the person presses ⏯ on the keyboard
- **THEN** the music pauses, and pressing it again resumes it

#### Scenario: Next from headphones
- **WHEN** the queue has a next item and the person presses next on their headphones
- **THEN** the next item plays and Now Playing shows its title

#### Scenario: Last item
- **WHEN** the last item in the queue plays
- **THEN** next is unavailable in the system's controls

#### Scenario: Turned off
- **WHEN** the person turns off "Control playback with media keys" in Settings
- **THEN** Lithium no longer handles media keys or shows in the system's Now Playing on this device
