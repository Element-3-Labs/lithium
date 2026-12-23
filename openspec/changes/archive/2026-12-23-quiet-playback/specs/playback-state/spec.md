## MODIFIED Requirements

### Requirement: Riding out a quiet stream
A web player SHALL open a converted stream again where it is only when nothing more has loaded for 20 s, more is left to load, and less than 30 s is loaded ahead of the playing point. The Apple TV player SHALL NOT watch what's loaded ahead (its player stops loading once it holds enough, which reads as stuck): it SHALL open a stream again only when the player has waited for data for 15 s, or failed. A player SHALL say "Reconnecting…" only once the server has failed to answer for 5 s, so after two failed checks at least; a stream opened again with the server answering, or one slow answer, SHALL show the loading spinner alone.

#### Scenario: Enough loaded ahead
- **WHEN** an Apple TV plays an episode whose remaining minutes are all loaded, and loads nothing more
- **THEN** it plays to the end, with no new stream and no "Reconnecting…"

#### Scenario: A lost request
- **WHEN** a web player's segment request is lost and what's loaded ahead falls below 30 s with nothing more loading for 20 s
- **THEN** the stream opens again where it is, with the spinner only

#### Scenario: One slow answer
- **WHEN** the player checks the server once and the check times out, and the next check answers
- **THEN** the player shows the spinner alone

#### Scenario: The server gone
- **WHEN** the server hasn't answered for 5 s while the player waits for data
- **THEN** the player shows "Reconnecting…" until it answers
