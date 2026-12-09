# Spec Delta

## Purpose
The Lithium website: the pages that present the product, its features, devices, documentation, downloads, release history and legal information.

## ADDED Requirements

### Requirement: Changelog page
The website SHALL have a Changelog page at `/changelog/` built from the repository's `CHANGELOG.md` at build time. It SHALL show one section per release, newest first, each headed by its version and date and holding that release's notes with their groups (New, Fixed…), links and emphasis. Each section SHALL have its own address, `/changelog/#v<version>`. It SHALL NOT show a release newer than the version the website announces. The footer SHALL link to it, and the site search SHALL find it. It SHALL be readable and navigable with a keyboard alone, with one heading per release.

#### Scenario: Latest release first
- **WHEN** a visitor opens `/changelog/` on a site announcing 0.5.2
- **THEN** the first section is "0.5.2", dated 9 December 2026, with its New and Fixed lists, followed by 0.5.1

#### Scenario: Section not released yet
- **WHEN** `CHANGELOG.md` has a section for 0.6.0 while the site announces 0.5.2
- **THEN** the page doesn't show 0.6.0

#### Scenario: Link to one release
- **WHEN** a visitor opens `/changelog/#v0.4.0`
- **THEN** the page scrolls to the 0.4.0 section

### Requirement: What's new links to the changelog
The header's version pill and the download page's "What's new in <version>" link SHALL go to that version's section of the Changelog page.

#### Scenario: Version pill
- **WHEN** a visitor clicks "v0.5.2" in the header
- **THEN** the Changelog page opens at the 0.5.2 section
