## ADDED Requirements

### Requirement: Monitor from an item's menu
A server admin SHALL be able to monitor or stop monitoring a movie, show, album or artist from its menu, on the web UI and on Apple TV, with the same effect as the Monitored switch on its page.

#### Scenario: An artist not monitored
- **WHEN** an admin opens an artist's menu and the artist isn't followed
- **THEN** the menu offers **Monitor**; choosing it follows the artist for new albums and a note says "Monitoring <name>"

#### Scenario: Already monitored
- **WHEN** the item is monitored
- **THEN** the menu offers **Unmonitor** instead

#### Scenario: Not an admin
- **WHEN** someone who doesn't run the server opens the menu
- **THEN** there is no Monitor or Unmonitor

### Requirement: Items say whether they are monitored
Items in lists and in `GET /items/{id}` SHALL carry `monitored`: true or false for a server admin on a movie, show, album or artist, null otherwise.

#### Scenario: A regular user
- **WHEN** a person who isn't an admin lists a library
- **THEN** `monitored` is null on every item
