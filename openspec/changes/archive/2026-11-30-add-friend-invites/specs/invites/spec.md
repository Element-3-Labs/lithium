## ADDED Requirements

### Requirement: Invite links for friends
An invite SHALL be usable by a household member through its web link, or by a friend's server through its friend link. Whichever is used first consumes it.

#### Scenario: One use
- **WHEN** a household member accepts an invite, and a friend's server then redeems it
- **THEN** the redemption gets `409`
