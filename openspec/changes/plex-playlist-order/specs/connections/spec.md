## ADDED Requirements

### Requirement: Copied Plex playlists keep Plex's order
Each Plex sync SHALL put the entries of a playlist or collection copied from Plex in Plex's order, including entries copied by earlier syncs. Entries added in Lithium SHALL stay, after Plex's, in their own order. A changed order SHALL be stamped so the person's other servers get it.

#### Scenario: A playlist reordered in Plex
- **WHEN** a copied Plex playlist is reordered in Plex, and Sam added a song to its Lithium copy, and Plex syncs
- **THEN** the Lithium copy lists Plex's entries in Plex's order, then Sam's song
