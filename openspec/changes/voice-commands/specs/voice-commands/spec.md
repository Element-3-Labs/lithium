# Spec Delta

## Purpose
Speaking to Lithium: holding a key or button, saying a command in English or French, and Lithium acting on it.

## ADDED Requirements

### Requirement: Understanding spoken commands
Spoken words SHALL be understood in English and French: alone, pause, resume (or play), next, previous and stop SHALL drive the player; a verb (play, shuffle, queue, play next, resume, watch, open, download, request, and their French words) with a title SHALL be that command; words alone SHALL name what to open. Politeness and articles ("please", "s'il te plaît", "the", "la playlist") SHALL be ignored.

#### Scenario: In French
- **WHEN** someone says "joue Daft Punk"
- **THEN** Daft Punk plays

#### Scenario: A name alone
- **WHEN** someone says "Daft Punk"
- **THEN** the artist's page opens

### Requirement: Clear or not
A command SHALL run at once when it is clear: the only matching command, or the one named exactly; a name SHALL open when a title, person or place has exactly that name. Otherwise the quick finder SHALL show the choices with the words heard.

#### Scenario: Unclear
- **WHEN** someone says a title nothing matches exactly
- **THEN** the quick finder opens with the words and its choices

### Requirement: Listening
Where the device can recognize speech, holding ⌥ Space SHALL listen until released, and a mic button SHALL listen until pressed again; what is heard SHALL show while listening. Releasing without words SHALL do nothing.

#### Scenario: Hold to talk
- **WHEN** someone holds ⌥ Space, says "pause" and releases
- **THEN** the music pauses
