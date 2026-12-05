## ADDED Requirements

### Requirement: Leaving a household
A server's owner SHALL be able to make the server forget its household: its config and household tokens are deleted, and its accounts stay, with their history, in no household, so that another household can link the server and adopt them.

#### Scenario: Joining another household
- **WHEN** the owner makes the server leave household A, then links household B and adopts Sam's account there
- **THEN** A's tokens no longer work, and Sam's account, with its history, is a person of B

#### Scenario: Not the owner
- **WHEN** an admin or a household person asks the server to leave its household
- **THEN** the server refuses

### Requirement: Servers of one computer
A household server whose address only the computer running it can reach SHALL be left out of the household's other devices, unless it is shared on the network.

#### Scenario: A laptop's own server
- **WHEN** a laptop's local server joined the household without being shared, and the TV syncs the household
- **THEN** the TV doesn't list the laptop's server
