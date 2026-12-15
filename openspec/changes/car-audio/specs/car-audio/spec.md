## ADDED Requirements

### Requirement: Music on the car's screen
The iPhone app SHALL offer a CarPlay audio interface and the Android phone app an Android Auto media interface. Their top level SHALL list Recently played, Playlists, Artists and Radios. Recently played SHALL list the albums played lately; Playlists the person's playlists with titles, except Later; Artists the music libraries' artists, each opening its albums; Radios the Made for you radios and the radio libraries' radios and stations. Lists SHALL come from the server the app is using. Without a signed-in server, or when the server fails, the car SHALL show why.

#### Scenario: Browsing an artist
- **WHEN** the driver opens Artists, then an artist
- **THEN** the car lists the artist's albums

#### Scenario: Not signed in
- **WHEN** the app has no server
- **THEN** the car shows "Sign in to a server in Lithium on your phone."

### Requirement: Playing from the car
Picking an album, playlist, radio or station on the car SHALL play it through the app's queue, as if picked in the app, and the car SHALL show Now Playing with play, pause, next and previous from the app's media session.

#### Scenario: An album
- **WHEN** the driver picks an album
- **THEN** its songs play in the app, and CarPlay shows Now Playing

### Requirement: Who may browse
On Android, only Android Auto, Android Automotive and the app itself SHALL get the lists; another app asking SHALL get nothing.

#### Scenario: Another app
- **WHEN** an app that isn't a car host connects to the browser service
- **THEN** it gets no root, and no list
