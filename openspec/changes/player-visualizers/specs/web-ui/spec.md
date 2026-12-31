## ADDED Requirements

### Requirement: Independent visualizers
Each animation of the full-screen music player SHALL be a visualizer on its own: its code, styles, pictures and options in one folder, which uses Lithium only through the visualizers' API and never another visualizer. The player SHALL not know any of them by name. One SHALL be loaded only when it is chosen or needed. While it loads, when it can't be loaded, or when the device can't draw it, the covers SHALL show in its place, with every control working.

#### Scenario: Another one is chosen
- **WHEN** someone picks a visualizer in the animation choice
- **THEN** the covers stay until it is loaded, then it shows, and the music never stops

#### Scenario: It can't be drawn
- **WHEN** the chosen visualizer fails on this device
- **THEN** the covers show instead, and it leaves the animation choice until the app starts again

#### Scenario: Chosen before this version
- **WHEN** a device remembers an animation and its options from an earlier version
- **THEN** the same animation shows, with the same options
