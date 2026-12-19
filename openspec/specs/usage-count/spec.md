# usage-count Specification

## Purpose
An anonymous daily count of active Lithium servers and the apps that use them, sent by the server only, with no identifier.

## Requirements

### Requirement: Daily anonymous count
The server SHALL send at most one count per UTC day to the usage endpoint, with only: its version, operating system, install kind, whether it is its first successful count of the ISO week and of the month, and the number of devices that used it in the last 24 hours by kind; the first count of a month SHALL also carry the devices of the last 30 days. It SHALL NOT send any identifier, name, address, or count of titles, users or libraries.

#### Scenario: First count of the month
- **WHEN** the server sends its first successful count of December
- **THEN** the count has `first_this_month: true` and the `apps_month_*` numbers

#### Scenario: Second count of the day
- **WHEN** a count was sent successfully today
- **THEN** the server sends nothing more until the next UTC day

#### Scenario: Failed send
- **WHEN** the endpoint can't be reached
- **THEN** nothing is recorded as sent and the server tries again the next hour

### Requirement: Turning it off
The count SHALL be on by default. An admin SHALL be able to turn it off in the server's Server settings, and `LITHIUM_USAGE=off` SHALL turn it off too. The settings SHALL show, on request, the exact JSON the next count would contain.

#### Scenario: Off
- **WHEN** an admin turns the setting off
- **THEN** the server sends no count

#### Scenario: See what's sent
- **WHEN** an admin presses "See what's sent"
- **THEN** a dialog shows the JSON of the next count, with no identifier

### Requirement: Relay
lithium.stream SHALL accept a count only when every key and value matches the payload, at most 20 an hour per IP, and SHALL forward it to PostHog (EU) as a personless `server_active` event with a fresh random distinct id, the country, and no IP address.

#### Scenario: Unknown key
- **WHEN** a count carries a key that isn't in the payload
- **THEN** the relay answers 400 and forwards nothing
