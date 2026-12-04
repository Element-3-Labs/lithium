# Spec Delta

## Purpose
How a new Lithium is set up: the first screen's choices, the setup wizard, the checklist that follows it, and using Lithium on one computer without a shared server.

## ADDED Requirements

### Requirement: Welcome choices
A Lithium with no server SHALL offer: "My files on this computer" (desktop only), a Lithium at home or elsewhere (found nearby or by address), joining a household (a household's master, nearby or by address), and adding servers from another device (a link code).

#### Scenario: A TV app
- **WHEN** a TV app opens for the first time
- **THEN** "My files on this computer" is not offered

### Requirement: This computer only
"My files on this computer" SHALL start the desktop's own server reachable from this computer only and not announced on the network, and SHALL NOT call it a server. "Share with your other devices" SHALL make it reachable and announced on the home network, and the choice SHALL be kept across restarts.

#### Scenario: Local by default
- **WHEN** someone picks "My files on this computer"
- **THEN** the server listens on the loopback address only

#### Scenario: Shared later
- **WHEN** they choose "Share with your other devices"
- **THEN** other devices on the network find it, also after the app restarts

### Requirement: Setup wizard
After its account, the setup wizard SHALL offer, each skippable, in order: a first library, the posters key, the household (its name and family members with an optional PIN and kids limit, this server as its master, without typing the password again), and importing from Plex. It SHALL end on a summary of what the checklist still offers.

#### Scenario: A family in the wizard
- **WHEN** the owner adds a kid with a PIN in the household step
- **THEN** Who's watching? lists the kid, who enters with the PIN and sees every library

### Requirement: Setup checklist
Owners SHALL see a checklist on Home with: a library, the posters key, the household, other servers (2 or more in the household), other devices (another device signed in), access from outside (remote access or a public name), downloads (allowed), and Plex (connected). Each step SHALL tick itself when done and link to where it's done. The checklist SHALL be dismissable as before.

#### Scenario: Ticks itself
- **WHEN** a second server is added to the household
- **THEN** "Other servers" shows done

### Requirement: Adding a server to a household
The owner or an admin, with the household unlocked and signed in to another server as its owner or admin, SHALL be able to add that server to the household; its people get no libraries there until chosen.

#### Scenario: Add the NAS
- **WHEN** the owner adds their NAS server to the household
- **THEN** it appears in the household's servers, and the editor offers its libraries for each person
