## ADDED Requirements

### Requirement: Home server at first launch
At first launch the app SHALL offer to connect a home server, and the desktop app SHALL also offer to start on this computer. Connecting needs an owner or admin username and password; the household's people then use the app by picking their profile. Starting on this computer SHALL create a local server and its household, asking only the person's name; the local owner's password is generated and kept in the system keychain.

#### Scenario: Start on this computer
- **WHEN** a person opens the desktop app the first time, chooses to start on this computer and types their name
- **THEN** a local server is running with them as owner, without any password asked, and they pick folders for their libraries

#### Scenario: A plain account
- **WHEN** someone connects a home server with an account that is neither the owner nor an admin
- **THEN** the app says to ask the server's owner to connect this device

#### Scenario: A server with no household
- **WHEN** the owner connects a server that has no household
- **THEN** a household is created on it, with its accounts as people, and the owner is in

### Requirement: Signing in to a home server later
On a computer whose household lives on its own local server, the app SHALL offer to sign in to a home server. The person SHALL choose, for each local profile, whether it is the same person as one of the home household, a new person, or removed. The local server SHALL then join the home household, each kept profile keeping its history there, and this computer SHALL use the home household.

#### Scenario: Profiles chosen one by one
- **WHEN** a computer has profiles Edgar and Kid, the home household has Edgar and Sam, and the person keeps "Edgar is Edgar" and "Kid is a new person"
- **THEN** "Who's watching?" lists Edgar, Sam and Kid, and Kid's watch history on this computer is intact

#### Scenario: A removed profile
- **WHEN** the person chooses to remove a local profile and confirms
- **THEN** its account and history on this computer are deleted
