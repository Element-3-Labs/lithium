## MODIFIED Requirements

### Requirement: TV mode in app shells
In a TV app shell, the web UI SHALL start in TV mode (10-foot layout, D-pad navigation, visible focus) without any URL parameter. A shell that also runs on phones and tablets (the Android app) SHALL start TV mode only on a TV device, decided by the device's own report of being a TV when the app starts.

#### Scenario: D-pad from launch
- **WHEN** the Fire TV app starts
- **THEN** the first focusable element is focused, and every screen works with the remote alone

#### Scenario: Android app on a phone
- **WHEN** the Android app starts on a phone or tablet
- **THEN** the web UI does not start in TV mode
