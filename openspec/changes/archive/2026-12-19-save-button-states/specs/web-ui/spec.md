## ADDED Requirements

### Requirement: Save buttons show their progress
Every button that saves settings SHALL read "Saving…" with a spinner while the save runs, then "Saved" with a check for 2 seconds, then its own label again. A failed save SHALL return the button to its label at once, with the page's error shown as before. While saving, the button SHALL ignore presses without losing the keyboard or remote focus, SHALL keep its width, and SHALL tell screen readers its state. These forms SHALL NOT also show a success toast.

#### Scenario: Download settings saved
- **WHEN** an admin presses Save in Download settings
- **THEN** the button reads "Saving…", then "Saved" while keeping the focus, then "Save" again

#### Scenario: A save fails
- **WHEN** a save is refused
- **THEN** the button reads its label again at once, and the page shows the error
