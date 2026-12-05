## ADDED Requirements

### Requirement: Monitored switch
Owners and admins SHALL be able to turn monitoring on and off for a movie, show, album or artist of a library. Turning a movie, show or album on SHALL create its wanted entry in the item's library with every episode monitored, or set an existing entry's monitoring to all, and search it. Turning it off SHALL set the entry's monitoring to none and keep the entry. Other users SHALL NOT see or change it.

#### Scenario: A movie in the library is monitored
- **WHEN** an admin turns Monitored on for a movie with a TMDB id
- **THEN** a wanted entry for it exists in the movie's library, monitored, and is searched for better quality

#### Scenario: Turned off
- **WHEN** the admin turns it off again
- **THEN** the wanted entry stays with monitoring none, and the item reads not monitored

#### Scenario: A user
- **WHEN** a user (not an admin) reads an item's monitoring
- **THEN** the server refuses

### Requirement: Followed artists
A monitored artist SHALL be followed for new albums: once a day, the server SHALL list the artist's albums and EPs at MusicBrainz and add to Wanted, in the artist's library and searched, each one not already wanted nor in the library. An artist followed from the switch SHALL take only albums released on or after the day they were followed; one imported from Lidarr SHALL take all of them. Unfollowing SHALL keep the albums already wanted.

#### Scenario: A new album
- **WHEN** a followed artist releases an album after they were followed
- **THEN** the next daily check adds it to Wanted

#### Scenario: An old album
- **WHEN** the artist has an album released before they were followed from the switch
- **THEN** it is not added
