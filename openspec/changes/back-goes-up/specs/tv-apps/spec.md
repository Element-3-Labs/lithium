## ADDED Requirements

### Requirement: Apple TV leaves only on a held Back
Signed in, a press of the Siri Remote's Back SHALL never leave the app: with nothing to go back to it goes to Home, and on Home it brings Home back to its top with the focus on its first tile. Holding Back SHALL leave the app (tvOS's own long press).

#### Scenario: Back on Home
- **WHEN** the person presses Back on Home
- **THEN** the app stays on Home, scrolled to its top

### Requirement: Apple TV Back goes to the page above
The Apple TV's Back SHALL go to the same page above as the web's (`pageParent`, `titleParent`): to it when it's in the stack, else in the shown page's place.

#### Scenario: An album opened from Home
- **WHEN** the person opens an album from Home and presses Back
- **THEN** the album's artist shows
