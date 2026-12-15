## ADDED Requirements

### Requirement: Intro and credits markers
The server SHALL find each episode file's intro (start and end) and credits (start), and a movie file's from its chapters, in a background job that waits while anything plays. A chapter named as an intro or as the credits SHALL be used as is. Otherwise, episodes of the same season SHALL be compared by sound: the longest stretch of at least 15 seconds two episodes share in their opening (at most 150 seconds) is the intro, and in their ending, the credits. Silence SHALL never count as shared. A playback session SHALL include the markers of the file it plays, and the players SHALL offer "Skip intro" inside the intro, jumping to its end, and "Skip credits" in the credits.

#### Scenario: A season's shared intro and credits
- **WHEN** a season's episodes share 25 seconds of sound early on and 25 seconds at the end, at different times in each
- **THEN** each episode's playback session gives its intro's start and end and its credits' start, within a second of where they are in that file

#### Scenario: Chapters say where
- **WHEN** a file has chapters named "Opening" and "End Credits"
- **THEN** its intro is the "Opening" chapter and its credits start with "End Credits"

#### Scenario: Skipping the intro
- **WHEN** someone plays an episode inside its intro
- **THEN** the player shows "Skip intro", and choosing it continues from the intro's end

#### Scenario: Nothing shared
- **WHEN** a season's episodes share no 15 seconds of sound and have no chapters
- **THEN** their sessions have no markers and the players show no skip button
