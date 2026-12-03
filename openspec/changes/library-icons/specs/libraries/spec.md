## ADDED Requirements

### Requirement: Library icons
An admin SHALL be able to choose an icon for a library from the clients' set, or none. Without one, a library SHALL show its kind's icon. The server SHALL accept icon names of 1 to 40 lowercase letters, digits and dashes; a client SHALL show the kind's icon for a name it doesn't know.

#### Scenario: Choosing an icon
- **WHEN** an admin picks "Popcorn" for "Dessins animés" and saves
- **THEN** the sidebar, Jump to… and the Libraries card show the popcorn icon for it

#### Scenario: Back to Automatic
- **WHEN** the admin picks Automatic and saves
- **THEN** the library shows its kind's icon again
