# Spec Delta

## ADDED Requirements

### Requirement: Player controls
The player SHALL show, Plex-style:
- the title, plus episode or year, with the poster;
- back 10 s, play/pause and forward 30 s;
- a scrubber with elapsed and remaining time and "Ends at";
- one settings panel (audio, subtitles with Find subtitles… and a size, quality), volume and full screen;
- a stream info view (method and reasons, source details, server);
- a pause screen with the title and overview.

The scrubber SHALL show the loaded range and the time under the pointer or focus. Keyboard and remote shortcuts SHALL be:
- play/pause: Space or K;
- back 10 s: ← or J; forward 30 s: → or L (when the controls are hidden on a TV, arrows move focus otherwise);
- volume: ↑ ↓;
- F full screen, M mute, S next subtitle, I info, N next episode;
- Esc closes the open panel, then the player.

Volume and mute SHALL be remembered on the device. Every control SHALL be reachable with a D-pad.

#### Scenario: Remaining time
- **WHEN** a 2-hour film is at 40 minutes
- **THEN** the player shows "0:40:00", "−1:20:00" and the clock time it will end

#### Scenario: Shortcuts
- **WHEN** the person presses → while the controls are hidden
- **THEN** playback jumps 30 seconds forward

### Requirement: Up next and episodes
When playing an episode, the player SHALL list the season's episodes (watched state, progress) and play the one chosen, from the same server when it has it. Thirty seconds before the end, or at the start of the credits when known, it SHALL show "Up next" with the next episode (the next season's first after a finale) and a 10-second countdown, then play it, unless cancelled. When the episode has intro or credits markers, the player SHALL show "Skip intro" while in the intro and "Skip credits" while in the credits.

#### Scenario: Binge
- **WHEN** an episode reaches its last 30 seconds and the person does nothing
- **THEN** the next episode starts after the countdown

#### Scenario: Cancel
- **WHEN** the person presses "Cancel" on the Up next card
- **THEN** the episode plays to its end and the player stays on it
