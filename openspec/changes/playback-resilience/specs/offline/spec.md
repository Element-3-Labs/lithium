## ADDED Requirements

### Requirement: Keep offline on every platform that can
Keep offline SHALL be offered in the desktop apps, the iPhone, iPad and Android apps (the app's own files), and in browsers and TVs whose web engine can write its private files (`createWritable`); elsewhere it SHALL not be offered. Android SHALL download natively and play kept files, in ExoPlayer and the web view, from a local server that answers range requests. iPhone and iPad downloads SHALL go on with the app in the background.

#### Scenario: Android plays a kept film
- **WHEN** a kept film is played on Android TV with no network
- **THEN** it plays and seeks from the device

#### Scenario: Safari 18
- **WHEN** the site is opened in a browser that can't write files
- **THEN** no Keep offline action is shown

### Requirement: Kept copies first, at once
When the app starts with the server unreachable (offline, or a tunnel where requests hang), it SHALL open within seconds, signed in as it was (who is signed in is kept on the device until the server says otherwise), and the kept titles SHALL be known before anything waits on the network, so playing one starts from the device at once, with no request to the server. A server known to be out of reach SHALL not be waited on for a kept title's details.

#### Scenario: Cold start in a tunnel
- **WHEN** the app is opened with the server unreachable and a kept film is played
- **THEN** it plays within 15 s without a playback request
