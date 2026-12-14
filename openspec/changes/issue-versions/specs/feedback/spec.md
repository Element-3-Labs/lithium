## ADDED Requirements

### Requirement: Versions on a posted issue report
A posted issue report sent with a diagnostic report SHALL show, on its GitHub issue, the app version and platform and the server version from that report, and nothing else from it.

#### Scenario: Report with diagnostics
- **WHEN** an issue report is posted on GitHub with a report naming app 0.6.5 on tizen and server 0.6.5 at 10.0.0.9
- **THEN** the issue reads "Versions: app 0.6.5 · tizen, server 0.6.5" and never names 10.0.0.9
