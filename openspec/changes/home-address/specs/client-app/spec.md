## ADDED Requirements

### Requirement: The server's home address at home
An app SHALL use the server's address on the local network instead of the address it was given while that address answers as the same server (same key), and SHALL go back to the given address when it doesn't. The address SHALL come from the server: the "Address on your home network" setting when an admin set it, else the one the server finds on its own. The app SHALL check when it starts, when it comes back to the front, and when the network changes. The address the person gave SHALL stay the one kept on the device.

#### Scenario: At home
- **WHEN** the app reaches the server by its public address and the server's home address answers with the same key
- **THEN** the app sends its requests and streams to the home address

#### Scenario: Away from home
- **WHEN** the home address doesn't answer
- **THEN** the app keeps (or goes back to) the address it was given

#### Scenario: Another server answers there
- **WHEN** a different server (another key) answers at the home address
- **THEN** the app keeps the address it was given

#### Scenario: Set by an admin
- **WHEN** an admin sets "Address on your home network"
- **THEN** the apps and casting devices use that address instead of the one found on its own
