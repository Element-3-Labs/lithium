# Spec Delta

## ADDED Requirements

### Requirement: Keyframe index
The server SHALL index video keyframes in the background:
- **What:** the times of each video file's keyframes, in libraries that aren't music.
- **When:** at startup and after each scan.
- **How:** one file at a time, kept until the file changes.
- **Priority:** opening a file that isn't indexed yet SHALL move it to the front of the queue.
- **Failure:** a file whose keyframes can't be read SHALL be marked so it isn't retried until it changes.

#### Scenario: New film
- **WHEN** a scan adds a film
- **THEN** its keyframes are read afterwards, without delaying the scan

#### Scenario: Replaced file
- **WHEN** a film's file is replaced and the next scan re-indexes it
- **THEN** its keyframes are read again
