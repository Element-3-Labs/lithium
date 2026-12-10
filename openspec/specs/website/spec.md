# website Specification

## Purpose
The Lithium website: the pages that present the product, its features, devices, documentation, downloads, release history and legal information.

## Requirements

### Requirement: Radio media page
The website SHALL have a Radio page at `/radio/` among its media pages, presenting the Radio library: stations found in a directory or added by their stream address, checked before they're kept, played live in the music player straight from the station, chosen by owners and admins. It SHALL be listed in the Media menu, the footer's Media column and the home page's media grid, and found by the site search. Its pictures SHALL be drawn diagrams, showing no real station's logo or brand. Like the other media pages, it SHALL work at phone width without sideways scrolling and with a keyboard alone.

#### Scenario: From the Media menu
- **WHEN** a visitor opens the Media menu
- **THEN** it lists Movies, TV Shows, Music and Radio, and Radio opens `/radio/`

#### Scenario: On the home page
- **WHEN** a visitor scrolls to "Made for each kind of media" on a wide screen
- **THEN** four tiles show, Radio last, its picture a drawing of a live station

#### Scenario: No station brands
- **WHEN** the Radio page is displayed
- **THEN** no picture on it shows a real station's logo or name
