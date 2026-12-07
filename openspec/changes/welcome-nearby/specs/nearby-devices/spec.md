## MODIFIED Requirements

### Requirement: Servers found on the network
The connect page in the desktop and Android apps SHALL list Lithium servers found on the network (`_lithium._tcp`) by name, and so SHALL the first-launch welcome screen, above its choices, together with nearby apps that offer servers. Choosing a server SHALL add it and open its sign-in; on the welcome screen, a home server SHALL open its owner sign-in, as under "Connect to my home server". When nothing is found, the welcome screen SHALL show only its choices.

#### Scenario: Server at home
- **WHEN** a new Android TV opens the connect page on a network with a Lithium server
- **THEN** the server is listed by name and can be added without typing its address

#### Scenario: Found on first launch
- **WHEN** the desktop app opens for the first time on a network with a Lithium server and another Lithium app
- **THEN** the welcome screen lists both under "Found on this network", above "Connect to my home server", and the server can be chosen in one step
