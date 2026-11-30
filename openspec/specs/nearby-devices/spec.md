# nearby-devices Specification

## Purpose
Native apps on the same network find each other and hand servers over after confirmation on both screens.

## Requirements

### Requirement: Apps announce themselves
While running, the desktop and Android apps SHALL advertise `_lithium-app._tcp` on the local network, with their device name. On `GET /offer` they SHALL answer with that name and the names of the servers they are signed in to, and never with addresses of private servers or tokens.

#### Scenario: Names only
- **WHEN** any device on the network asks a desktop app for its offer
- **THEN** it learns "Edgar's MacBook" and "Claudy, Home", and nothing that signs in

### Requirement: Asking for servers
A device SHALL be able to ask a nearby app for its servers. Asking SHALL show a 4-digit code. The other app SHALL show the requester's name and the same code, and SHALL send nothing until the person accepts there. On acceptance, it SHALL give the requester a new device sign-in on each of its servers. On refusal, or after 2 minutes without an answer, the request SHALL fail without sending anything.

#### Scenario: TV asks the laptop
- **WHEN** a TV asks a laptop for its servers and the person accepts on the laptop after checking the code
- **THEN** the TV adds both servers, signed in, and each server lists the TV as a device

#### Scenario: Refused
- **WHEN** the person refuses on the laptop
- **THEN** the TV shows that the request was declined, and no token left the laptop

### Requirement: Servers found on the network
The connect page in the desktop and Android apps SHALL list Lithium servers found on the network (`_lithium._tcp`) by name. Choosing one SHALL add it and open its sign-in.

#### Scenario: Server at home
- **WHEN** a new Android TV opens the connect page on a network with a Lithium server
- **THEN** the server is listed by name and can be added without typing its address
