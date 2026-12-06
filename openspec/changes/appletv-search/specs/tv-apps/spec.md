## ADDED Requirements

### Requirement: Apple TV search by voice
The Apple TV app SHALL have a Search screen whose text field is focused on arrival, so the remote's Siri button dictates into it. Holding Play/Pause SHALL open it from any screen except the player, when signed in. Results SHALL show as rows of posters by kind, and choosing one SHALL open its page.

#### Scenario: Hold Play/Pause, then speak
- **WHEN** a signed-in person holds Play/Pause on Home, then holds Siri and says "Sintel"
- **THEN** Search opens with the words in its field, and Sintel appears under "Movies & shows"

#### Scenario: Not during playback
- **WHEN** a person holds Play/Pause while a video plays
- **THEN** Search does not open

#### Scenario: Nothing matches
- **WHEN** the words match no title
- **THEN** the screen says "Nothing found for" followed by the words
