# testing Specification

## Purpose
TBD - created by archiving change e2e-coverage. Update Purpose after archive.

## Requirements

### Requirement: Every feature is walked end to end
Every feature in the website's catalog SHALL be walked by at least one e2e script, named in `apps/web/tests/e2e/coverage.ts`, which uses the feature as a person would and checks its result. A feature no browser can walk SHALL say why there, and name what tests it. The web unit tests SHALL fail when a feature has neither.

#### Scenario: A feature added without a script
- **WHEN** a feature joins the catalog and no script is named for it
- **THEN** the web unit tests fail and name it
