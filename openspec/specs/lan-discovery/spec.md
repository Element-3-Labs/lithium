# lan-discovery Specification

## Purpose
Lets apps on the same local network find a running Lithium server automatically, with no address to type.

## Requirements

### Requirement: mDNS advertisement
While running with discovery enabled, the server SHALL advertise a DNS-SD service of type `_lithium._tcp` on the local network, on the port it listens on. It SHALL carry these TXT records:
- `id` (server id);
- `name` (server name);
- `key` (public key);
- `version`;
- `api` (`/api/v1`).

The instance name SHALL include the server name. On shutdown the advertisement SHALL be withdrawn.

#### Scenario: App finds the server
- **WHEN** an app on the same network browses for `_lithium._tcp`
- **THEN** it finds the server with its port, id, name and key

#### Scenario: Server stops
- **WHEN** the server shuts down gracefully
- **THEN** the service is withdrawn from the network

### Requirement: Discovery can be disabled and never blocks startup
Discovery SHALL be on by default and SHALL be turned off by the `discovery` setting. If the advertisement cannot be started, the server SHALL log a warning and keep running.

#### Scenario: No multicast
- **WHEN** the machine has no multicast-capable network
- **THEN** the server starts normally and logs that discovery is unavailable

### Requirement: Apps browse and announce
The desktop and Android apps SHALL browse for `_lithium._tcp` servers to offer them on the connect page, and SHALL advertise themselves as `_lithium-app._tcp` while running (see `nearby-devices`). Failing to use the network SHALL never block the app; the lists stay empty.

#### Scenario: No multicast
- **WHEN** the network blocks multicast
- **THEN** the connect page shows no nearby devices or servers, and typing an address or a link code still works
