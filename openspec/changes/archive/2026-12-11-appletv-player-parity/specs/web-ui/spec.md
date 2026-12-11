## ADDED Requirements

### Requirement: Video player skip bubble
In the video player, ⟲ 10 and ⟳ 30 (the buttons, the arrow keys, J and L, the command palette and the system's media controls) SHALL show a bubble: "−10 s" in the left third or "+30 s" in the right third, with the time it lands on under it, adding up skips in the same direction made within 800 ms. With the controls hidden, a skip SHALL NOT show them. The system's "seek forward" without an offset SHALL move 30 seconds, "seek backward" 10.

#### Scenario: Skipping with the controls hidden
- **WHEN** the controls are hidden and the person presses Right twice quickly
- **THEN** a bubble on the right reads "+60 s" with the target time, the controls stay hidden, and the video plays 60 seconds further

### Requirement: TV mode OK with hidden controls
In TV mode, OK with the video player's controls hidden SHALL play or pause and show the controls, whatever hidden control kept focus; on Skip or Up next it SHALL press that button.

#### Scenario: Pausing from hidden controls
- **WHEN** the controls hid while the focus was on Forward 30 seconds and the person presses OK
- **THEN** the video pauses and the controls show, without skipping
