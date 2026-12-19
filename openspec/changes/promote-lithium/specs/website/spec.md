# Spec Delta

## ADDED Requirements

### Requirement: Alternatives pages
The website SHALL have a page for each alternative people search for, under `/alternatives/`: a Plex alternative, a Jellyfin alternative, Sonarr and Radarr in one app, a music server for Subsonic and Jellyfin apps, and a media server for a NAS (no page for an app not released yet: those wait until it is). Each page SHALL say in its title and first heading what it is an alternative to, compare jobs done (as the Compare page does) and link to the Download page and the Compare page. A page SHALL make no claim that is not measured or checkable: no user counts, speed, quality or popularity comparisons, and nothing about the other tool beyond the jobs compared. The pages SHALL be listed on the Compare page, in the sitemap and in the site search, and SHALL work at phone width and with a keyboard alone.

#### Scenario: A visitor searching for a Plex alternative
- **WHEN** a visitor opens `/alternatives/plex/`
- **THEN** the title and first heading name Plex, the page lists the jobs Lithium does in its place, and a button opens the Download page

#### Scenario: From the Compare page
- **WHEN** a visitor reaches the end of the Compare page
- **THEN** it links to every alternatives page

#### Scenario: No unmeasured claims
- **WHEN** an alternatives page is displayed
- **THEN** it holds no user count, testimonial, benchmark or claim that Lithium is faster, better or more popular

#### Scenario: Found by search engines
- **WHEN** the site is built
- **THEN** every alternatives page is in the sitemap, and the deploy tells search engines it changed

### Requirement: Structured data for the app
The home page and the Download page SHALL describe Lithium as a software application in structured data: its name, description, category, platforms, price (free), license, image, latest version and download page. Each alternatives page SHALL describe the same application, so search results can show it as an app.

#### Scenario: The latest version
- **WHEN** the site is built for a release
- **THEN** the structured data on the home page and the Download page carries that release's version and the Download page's address

#### Scenario: On an alternatives page
- **WHEN** `/alternatives/jellyfin/` is built
- **THEN** it carries the application's structured data
