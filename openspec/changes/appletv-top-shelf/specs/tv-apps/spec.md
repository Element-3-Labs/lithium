## ADDED Requirements

### Requirement: Apple TV Top Shelf shows the newest videos
The Apple TV app SHALL provide a Top Shelf: when Lithium is highlighted on the Home Screen, a "Recently added" row SHALL show up to 12 of the newest movies, shows and videos across the servers in use, with their posters, newest first, a title once. Music SHALL NOT appear there. Selecting one SHALL open its title page in the app, and Play SHALL play it. The app SHALL refresh the row at launch, when the servers in use change, and when it goes to the background. With no server signed in, the row SHALL be empty and tvOS SHALL show the app's static banner.

#### Scenario: A new movie on the Top Shelf
- **WHEN** a movie was added to a library and the person leaves the app
- **THEN** highlighting Lithium on the Home Screen shows the movie's poster first in "Recently added"

#### Scenario: No music
- **WHEN** the newest additions are albums
- **THEN** the Top Shelf shows only the newest movies and shows

#### Scenario: Opened from the Top Shelf
- **WHEN** the person selects a poster on the Top Shelf
- **THEN** the app opens that title's page; pressing Play there plays it

#### Scenario: Signed out
- **WHEN** the person signs out of every server
- **THEN** the Top Shelf shows the app's static banner
