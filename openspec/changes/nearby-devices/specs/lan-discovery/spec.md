# Spec Delta

## ADDED Requirements

### Requirement: Apps browse and announce
The desktop and Android apps SHALL browse for `_lithium._tcp` servers to offer them on the connect page, and SHALL advertise themselves as `_lithium-app._tcp` while running (see `nearby-devices`). Failing to use the network SHALL never block the app; the lists stay empty.

#### Scenario: No multicast
- **WHEN** the network blocks multicast
- **THEN** the connect page shows no nearby devices or servers, and typing an address or a link code still works
