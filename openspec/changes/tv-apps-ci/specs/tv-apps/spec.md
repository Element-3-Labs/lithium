## ADDED Requirements

### Requirement: Every TV app is built by CI
A GitHub Actions workflow SHALL build the Android TV, Apple TV, Xbox, webOS and Tizen apps when their files, the web UI or the shared packages change, and when started by hand, and SHALL upload each build as an artifact.

#### Scenario: A web UI change
- **WHEN** a push to `main` changes `apps/web/**`
- **THEN** the workflow builds every TV app and uploads the APK, the Xbox package, the `.ipk`, the Tizen folder and the Apple TV simulator app

#### Scenario: A build breaks
- **WHEN** one app's build fails
- **THEN** its job fails and the other apps are still built

### Requirement: Apple TV app starts without its stored session
The Apple TV app SHALL leave its loading screen when its stored session can't be read, and start signed out.

#### Scenario: Unreadable secure store
- **WHEN** reading the stored server and token fails
- **THEN** the app shows the connect screen instead of a spinner
