# Spec Delta

## ADDED Requirements

### Requirement: Truthful product claims
The website SHALL present only shipped features as available. Apps or casting targets not yet released SHALL be marked "Coming". The website SHALL state the software's license as in the repository (Apache-2.0, open source) and SHALL NOT call Lithium open source.

#### Scenario: License
- **WHEN** a visitor reads the home page or the footer
- **THEN** the license is Apache-2.0 and no page says AGPL or FSL

#### Scenario: Unreleased TV app
- **WHEN** a visitor reads the list of platforms
- **THEN** Android TV, Fire TV, Apple TV, Samsung, LG and Xbox are marked "Coming"

### Requirement: Downloads page
The website SHALL have a Downloads feature page describing the built-in download client: queue and details, the weekly speed schedule, adding torrents, watch folder, low-disk guard, auto-remove and alerts, and downloads into libraries; the home page SHALL link to it.

#### Scenario: From the home page
- **WHEN** a visitor follows the downloads highlight on the home page
- **THEN** the Downloads feature page opens
