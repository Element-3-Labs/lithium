## ADDED Requirements

### Requirement: Linked servers on the overview
The overview's Status tab SHALL show a "Linked servers" panel when the server is linked to others, in either direction. It SHALL list the servers it shows titles from, each with its state, its last check and the titles it shows here, and the servers linked to it, each with its streams playing now and the libraries it sees. Each name SHALL open Settings → Linked servers. A server with no links SHALL show no panel.

#### Scenario: A server that shows a friend's titles
- **WHEN** the admin opens the overview of a server that shows Den's titles
- **THEN** the Linked servers panel lists Den, "Linked · checked just now" and "1 title from 1 library"

#### Scenario: A server others are linked to
- **WHEN** Den's admin opens Den's overview
- **THEN** the panel lists the linked server under "Linked to this server", with "Nothing playing" and the libraries it sees

#### Scenario: No links
- **WHEN** a server has no links
- **THEN** its overview shows no Linked servers panel
