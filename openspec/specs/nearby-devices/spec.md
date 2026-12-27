# nearby-devices Specification

## Purpose
Native apps on the same network find each other and hand servers over after confirmation on both screens.

## Requirements

### Requirement: Apps announce themselves
While running, the desktop and Android apps SHALL advertise `_lithium-app._tcp` on the local network, with their device name. On Android 17 and later, the Android app SHALL start advertising only once it may use the local network (`local-network-permission`). On `GET /offer` they SHALL answer with that name and the names of the servers they are signed in to, and never with addresses of private servers or tokens.

#### Scenario: Names only
- **WHEN** any device on the network asks a desktop app for its offer
- **THEN** it learns "Edgar's MacBook" and "Claudy, Home", and nothing that signs in

#### Scenario: Not before it may
- **WHEN** an Android 17 phone hasn't been allowed to use the local network
- **THEN** it doesn't advertise itself, and starts as soon as the person allows it

### Requirement: Asking for servers
A device SHALL be able to ask a nearby app for its servers. Asking SHALL show a 4-digit code. The other app SHALL show the requester's name and the same code, and SHALL send nothing until the person accepts there. On acceptance, it SHALL give the requester a new device sign-in on each of its servers. On refusal, or after 2 minutes without an answer, the request SHALL fail without sending anything.

#### Scenario: TV asks the laptop
- **WHEN** a TV asks a laptop for its servers and the person accepts on the laptop after checking the code
- **THEN** the TV adds both servers, signed in, and each server lists the TV as a device

#### Scenario: Refused
- **WHEN** the person refuses on the laptop
- **THEN** the TV shows that the request was declined, and no token left the laptop

### Requirement: Servers found on the network
The connect page in the desktop and Android apps SHALL list Lithium servers found on the network (`_lithium._tcp`) by name, and so SHALL the first-launch welcome screen, above its choices, together with nearby apps that offer servers. Choosing a server SHALL add it and open its sign-in; on the welcome screen, a home server SHALL open its owner sign-in, as under "Connect to my home server". When nothing is found, the welcome screen SHALL show only its choices.

On Android 17 and later, before the app may use the local network: the welcome screen SHALL show "Find servers on this network" in place of the list, which asks (`local-network-permission`) and then lists what it finds. Opening the connect page SHALL ask, if the app hasn't asked yet. When the app may not use the local network, both SHALL say so in place of the list, with the offer to ask again, and typing an address SHALL still work.

#### Scenario: Server at home
- **WHEN** a new Android TV opens the connect page on a network with a Lithium server
- **THEN** the server is listed by name and can be added without typing its address

#### Scenario: Found on first launch
- **WHEN** the desktop app opens for the first time on a network with a Lithium server and another Lithium app
- **THEN** the welcome screen lists both under "Found on this network", above "Connect to my home server", and the server can be chosen in one step

#### Scenario: First launch on Android 17
- **WHEN** an Android 17 TV opens for the first time
- **THEN** nothing asks yet; the welcome screen offers "Find servers on this network", and choosing it explains, asks, and then lists the server at home

#### Scenario: Refused on Android 17
- **WHEN** the person refused the local network on an Android 17 TV and opens the connect page
- **THEN** the page says Lithium may not look for servers on this network and offers "Allow local network"; typing an address still works
