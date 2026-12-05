# Spec Delta

## Purpose
Lets people fill multi-line text fields by speaking, which matters most on TVs where typing with a remote is impractical.

## ADDED Requirements

### Requirement: Speech icon in text fields
Every multi-line text field SHALL show a speech icon inside the field when the device can recognize speech, and SHALL show none otherwise. The icon SHALL be a button labelled "Hold to dictate", reachable with a keyboard or D-pad.

#### Scenario: Device without recognition
- **WHEN** a text field is shown on a device that can't recognize speech
- **THEN** it has no speech icon

### Requirement: Hold to dictate
Holding the icon (pointer pressed, or Enter, Space or OK held while it has focus) SHALL start listening, and releasing SHALL stop. While listening, the words heard SHALL appear in the field after its existing text, separated by a space, and the icon SHALL show that it is listening. On release the field SHALL keep the final words, cut to the field's maximum length, and focus SHALL move to the end of the field's text. Escape while holding SHALL cancel and restore the text from before. Key repeats SHALL NOT restart listening. Dictation SHALL NOT run while a voice command is being listened to, and the other way round.

#### Scenario: Dictating an issue on a TV
- **WHEN** a person holds OK on the speech icon of "What happened?", says "the movie stops after a minute", and releases
- **THEN** the field contains "the movie stops after a minute" and focus is at its end

#### Scenario: Cancel
- **WHEN** a person presses Escape while holding the icon
- **THEN** the field has the text it had before

### Requirement: Speech on Android TV
The Android app SHALL recognize speech with the device's speech recognition when the device offers it, asking for the microphone permission the first time; both dictation and voice commands SHALL use it. When the permission is refused or recognition fails, the person SHALL be told why.

#### Scenario: Permission refused
- **WHEN** a person refuses the microphone permission
- **THEN** the app says it isn't allowed to listen, and the field keeps its text
