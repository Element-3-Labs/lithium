## ADDED Requirements

### Requirement: Album imports
A finished download for a wanted album SHALL import every audio file and its cover images into the album's existing folder, else `Artist/Album (Year)/` in the music library, keeping the file names. After the rescan, the album SHALL be matched to the wanted release group. Lithium SHALL never overwrite a file. Album imports SHALL never remove older tracks, even with "replace upgrades" on.

#### Scenario: Album imported
- **WHEN** a linked album download with 12 FLAC tracks and `cover.jpg` finishes
- **THEN** the tracks and the cover appear under `Sia/1000 Forms of Fear (2014)/`, and the wanted album becomes available
