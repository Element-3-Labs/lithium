## ADDED Requirements

### Requirement: Private amount on the supporters board
A donor who appears on the supporters board SHALL be able to keep their amount private: the board SHALL rank them by their total but SHALL NOT expose it, showing "Private" instead.

#### Scenario: A private donor
- **WHEN** Mia gives $25 with "Keep my amount private" and $25 without it, and Leo gives $30
- **THEN** the board lists Mia first with "Private" and Leo second with $30, and the board's data carries no amount for Mia

#### Scenario: Not on the board
- **WHEN** a donor leaves "Show me on the supporters board" off
- **THEN** "Keep my amount private" can't be ticked, and the donation counts as anonymous
