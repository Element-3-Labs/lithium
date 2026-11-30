# device-linking Specification

## Purpose
Hand a device's servers to another device of the same person, with no account outside those servers.

## Requirements

### Requirement: Device tokens for other devices
`POST /api/v1/me/devices` with a name SHALL create a new session for the signed-in person and return its token. The session SHALL appear in the person's device list under that name and SHALL be revocable without affecting the device that created it. `PATCH /api/v1/me/device` SHALL rename the session making the request. Empty names SHALL be refused.

#### Scenario: Revoking a linked TV
- **WHEN** the person signs out "Living room TV" from their device list
- **THEN** the TV's token stops working and the phone that linked it stays signed in

### Requirement: Link codes
`POST /api/v1/links` (signed in) SHALL accept 1 to 20 servers, each with an http(s) address, a name, a key and a token, and SHALL return a 6-digit code. `POST /api/v1/links/claim` with that code SHALL return the servers once. A code SHALL expire after 10 minutes. Wrong codes SHALL be throttled like failed sign-ins: after 10 failures in 15 minutes, claims SHALL be refused with `429` for the rest of that window.

#### Scenario: Claimed once
- **WHEN** a TV claims a code, and then the same code is claimed again
- **THEN** the TV gets the servers and the second claim gets `404`

#### Scenario: Guessing
- **WHEN** someone tries many wrong codes
- **THEN** further claims answer `429` until the window passes

### Requirement: Linking in the apps
Settings → Servers SHALL offer "Link a device": choose servers, then show a code, the address of the server holding it and a QR code. The connect page SHALL offer "From another device": entering the code (and the address when the device doesn't know that server) SHALL add every server in the bundle, signed in, named after this device.

#### Scenario: TV from a laptop
- **WHEN** a laptop with two servers links a new TV and the code is typed on the TV
- **THEN** the TV shows both servers' libraries without signing in, and each server lists the TV as a device
