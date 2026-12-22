## ADDED Requirements

### Requirement: Riding out a quiet stream
A player SHALL open a converted stream again where it is only when nothing more has loaded for 20 s, more is left to load, and less than 30 s is loaded ahead of the playing point. A player holding more than that ahead SHALL go on playing: Apple's players stop loading for a while once they hold enough. A player SHALL say "Reconnecting…" only when the server hasn't answered for 5 s; a stream opened again with the server answering, or a shorter trouble, SHALL show the loading spinner alone.

#### Scenario: Enough loaded ahead
- **WHEN** an Apple TV plays a film with 97 s loaded ahead and loads nothing more for 20 s
- **THEN** the film plays on, with no new stream and no "Reconnecting…"

#### Scenario: A lost request
- **WHEN** a segment request is lost and what's loaded ahead falls below 30 s with nothing more loading for 20 s
- **THEN** the stream opens again where it is, with the spinner only

#### Scenario: The server gone
- **WHEN** the server hasn't answered for 5 s while the player waits for data
- **THEN** the player shows "Reconnecting…" until it answers
