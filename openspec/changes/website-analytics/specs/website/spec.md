# Spec Delta

## ADDED Requirements

### Requirement: Analytics only with consent
The website SHALL load analytics only after the visitor chooses Accept in the cookie banner. Before that, and after Decline, nothing SHALL be sent to the analytics service. Choosing Decline after Accept SHALL stop counting at once and delete the identifier the analytics service stored. The analytics SHALL NOT record screens, keystrokes, what is typed into forms, the docs server address or API token, or donors' names and messages. The privacy and cookie policies SHALL describe what is counted.

#### Scenario: A visitor who declines
- **WHEN** a visitor chooses Decline and browses the site
- **THEN** no request reaches the analytics service

#### Scenario: A download after Accept
- **WHEN** a visitor who accepted clicks "Download for macOS"
- **THEN** a `download_clicked` event is sent with platform `macos`, its architecture, file format and version

### Requirement: Download totals from GitHub
A daily job SHALL send the GitHub download count of every release installer and server archive to the analytics service, with its platform, architecture, format and version. Signatures, updater files and other assets SHALL be skipped.

#### Scenario: A release file
- **WHEN** the job runs and a release has `Lithium_0.1.0_aarch64.dmg` downloaded 3 times
- **THEN** a `github_downloads` event is sent with platform `macos`, arch `arm64`, format `dmg` and total 3
