# local-network-permission Specification

## Purpose
On Android 17 and later, an app may reach the local network only with the person's permission. This capability says when the Android app asks for it, how it explains why, and what it shows when it may not.

## Requirements

### Requirement: Asked when the local network is first needed
On Android 17 and later, the Android app SHALL ask to use the local network the first time it needs it: before it starts finding nearby devices and servers, or before its first request to a server at a local address. A local address is a private IPv4 address (10/8, 172.16/12, 192.168/16), a link-local address, `localhost`, an `fe80::` or `fd` IPv6 address, a `.local` name, or a name without a dot. The app SHALL NOT ask before then (not at its first launch, and not for a server at a public address). Below Android 17, the app SHALL NOT ask, and SHALL reach the local network as before. Browsers and the other apps SHALL NOT be affected.

#### Scenario: A server at home
- **WHEN** a new Android 17 TV connects to `192.168.1.20:8730`
- **THEN** the app explains why it needs the local network and asks before the first request goes out

#### Scenario: A remote server only
- **WHEN** the person signs in to `https://lithium.example.com` only, and nearby devices haven't been looked for yet
- **THEN** the app never asks

#### Scenario: Android 16
- **WHEN** the app runs on Android 16 and connects to a server at home
- **THEN** no explanation and no system dialog show, and the server answers

### Requirement: An explanation comes first
Before Android's dialog, the app SHALL show its own short explanation: what it needs (to reach Lithium servers and devices on this network) and why it asks now. The explanation SHALL have one action that goes on to Android's dialog and one that dismisses it. It SHALL be fully usable with a D-pad, with the focus on the action that goes on. The app SHALL show it once per need: a dismissal counts as a refusal until the person asks again.

#### Scenario: With the remote
- **WHEN** the explanation opens on a TV
- **THEN** the focus is on "Continue", Select opens Android's dialog, and Back closes the explanation as "Not now"

### Requirement: Refused, it says why and offers to ask again
When the app may not use the local network, local servers SHALL show that Lithium isn't allowed to use the local network, instead of "isn't answering". They SHALL offer to ask again. Once Android stops showing its dialog, the offer SHALL open the app's settings page instead. The connect page SHALL say why it finds no nearby devices and servers, with the same offer. Servers at public addresses SHALL keep working. When the person allows it later (here or in Android's settings), local servers and nearby discovery SHALL work without restarting the app.

#### Scenario: Refused, then allowed
- **WHEN** the person refuses, opens the home server, chooses "Allow local network" and allows it
- **THEN** the home server answers and its page loads, without restarting the app

#### Scenario: Android no longer asks
- **WHEN** Android won't show the dialog again
- **THEN** "Allow local network" opens Lithium's page in Android's settings

#### Scenario: A name that points home
- **WHEN** a server whose name resolves to a home address doesn't answer and the permission isn't granted
- **THEN** its "isn't answering" message also offers "Allow local network"
