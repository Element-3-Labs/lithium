## ADDED Requirements

### Requirement: Servers that don't answer
The client SHALL know, while it runs, which of its servers answer: a server whose events connection stays closed for 4 seconds and whose health check fails, or whose request can't reach it, SHALL count as down until any request or the events connection reaches it again; without a network, every server SHALL count as down. No extra background polling SHALL be added.

While a server is down, the client SHALL show it, calmly and in the same words ("‹Server› isn't answering", with the same icon), wherever its content appears:
- its media tiles dimmed with a small mark, except titles downloaded to this device, which stay playable;
- its libraries kept in the sidebar (from the last list the client saw), with the icon;
- one line at the top of Home naming the servers that are down, with Try again;
- an empty state on its library and title pages instead of an error;
- its status in Settings → Servers.

When the server set a message for when it's unavailable, that message SHALL be shown with the line, the empty states, the sidebar and Settings → Servers. When the server answers again, its content SHALL come back without a reload.

#### Scenario: A server stops
- **WHEN** one of two servers stops answering
- **THEN** within about five seconds its tiles are dimmed with the mark, its sidebar libraries show the icon, and Home names it with Try again

#### Scenario: The owner's message
- **WHEN** a server whose owner wrote "The NAS sleeps from 1 to 7 am" stops answering
- **THEN** Home and its library page show that message

#### Scenario: Downloaded title
- **WHEN** a title from a server that isn't answering is downloaded to this device
- **THEN** its tile is not dimmed and it plays

#### Scenario: Back
- **WHEN** the server answers again
- **THEN** its tiles, libraries and rows come back without a reload
