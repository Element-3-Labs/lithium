# Spec Delta

## Purpose
Lets each person choose the language they speak and the language of descriptions, separately from the UI's language.

## ADDED Requirements

### Requirement: Languages per profile
Each profile SHALL have a spoken language and a content language, each a language tag with a region (e.g. `fr-FR`) or unset. Unset SHALL mean the device's language. The server SHALL refuse a tag that doesn't look like `en` or `en-US`. Speech recognition SHALL listen in the spoken language; Discover SHALL show descriptions in the content language.

#### Scenario: French speaker on an English device
- **WHEN** a person whose spoken language is fr-FR holds the voice key on a device set to English
- **THEN** speech is recognized in French

#### Scenario: Unset
- **WHEN** a profile has no spoken language
- **THEN** speech is recognized in the device's language

### Requirement: Choosing languages
The setup wizard's account step SHALL ask the owner for a spoken language and a content language, preset from the device's language; the owner's content language SHALL become the server's metadata language. Each person added in the household step SHALL get a language, preset to the owner's spoken language, used for both. Settings → Your account → Languages SHALL let each person change both, or go back to the device's language.

#### Scenario: Wizard
- **WHEN** the owner chooses Français (France) to speak and Deutsch (Deutschland) for descriptions during setup
- **THEN** their profile has fr-FR and de-DE, and the server's metadata language is de-DE

### Requirement: Spoken replies
When a voice command is done, the app SHALL say its reply aloud in the spoken language when it has replies in that language (English, French), else in English, unless "Answer aloud on this device" is off. Dictation SHALL never speak. A device without text-to-speech SHALL stay silent.

#### Scenario: Pause in French
- **WHEN** a person whose spoken language is fr-FR says "pause" while music plays
- **THEN** the app says "En pause" in French and the pill shows "Paused"
