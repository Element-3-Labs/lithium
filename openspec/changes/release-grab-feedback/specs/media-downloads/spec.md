## ADDED Requirements

### Requirement: Grab feedback
Grabbing a release SHALL show that it's being added, then that it was added (with a way to open Downloads), or why it was refused.

#### Scenario: Added
- **WHEN** an admin grabs a release and the server accepts it
- **THEN** its button reads "Added" and a toast offers to open Downloads

#### Scenario: Refused
- **WHEN** the server refuses the grab
- **THEN** the reason is shown and the button stays a Grab

### Requirement: Releases already in Downloads
Release search results SHALL say which releases are already in Downloads (same torrent hash, or grabbed before for a download still listed), and those SHALL NOT be grabbed again.

#### Scenario: Already downloading
- **WHEN** a search lists a release whose torrent is in Downloads
- **THEN** its button reads "In Downloads" and is disabled

### Requirement: Search now answers
Searching a wanted title now SHALL wait for the search and return the releases it grabbed.

#### Scenario: Something found
- **WHEN** the search grabs releases
- **THEN** the page lists them in a toast with a way to open Downloads

#### Scenario: Nothing fits
- **WHEN** nothing is grabbed
- **THEN** the page says nothing fits yet and that Lithium keeps looking

### Requirement: A wanted title's download in progress
A wanted title or episode being downloaded SHALL show its download's progress, speeds, time left, peers and seeds instead of "Downloading".

#### Scenario: Movie being downloaded
- **WHEN** a wanted movie's download is under way
- **THEN** its page shows the percentage, speeds, time left and peers, live

### Requirement: A wanted title's releases on arrival
A wanted movie or album page SHALL list its releases as soon as it opens. The automatic search is labelled "Grab the best match".

#### Scenario: Opening a wanted movie
- **WHEN** an admin opens a wanted movie
- **THEN** its releases are listed under "Releases", with no button needed to show them
