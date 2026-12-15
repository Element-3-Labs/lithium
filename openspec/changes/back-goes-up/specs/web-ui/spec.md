## ADDED Requirements

### Requirement: Pages are kept on phones, changed at once elsewhere
At phone width, a page opened from another SHALL keep the page underneath alive and slide in over it; Back to a kept page SHALL show it as it was, at its scroll position, without loading it again. Wider (desktop, iPad, browsers) and in TV mode, one page SHALL be rendered at a time, so a large library left behind costs nothing; a page change SHALL show the new page at once, with no fade, nothing sliding and no poster moving between pages (a cross-fade made every page change wait for its snapshots and animation: a title opened about 40% slower). Back (and Forward) SHALL bring a page back scrolled where it was left and as it was: its titles and their pictures in its first frame, with no skeletons and nothing moving; a library SHALL not load its titles again, Home and a title page MAY refresh in place.

#### Scenario: A page change on a desktop window
- **WHEN** the person opens a title from a library on a desktop window
- **THEN** the title's page replaces the library at once: nothing fades or slides

#### Scenario: Back to a library on a desktop window
- **WHEN** the person opens a show from a scrolled library on a desktop window and goes back
- **THEN** the library shows again, scrolled where it was, its titles and pictures in its first frame, without loading its titles again

#### Scenario: Back to a library on a phone
- **WHEN** the person opens a show from a library on a phone and goes back
- **THEN** the same library page slides back, scrolled where it was, without loading its titles again

### Requirement: The media menu goes up
An item's menu SHALL offer to go to the page above it: an album's artist, a track's album and artist, an episode's season and show, a season's show; and every title's library, named after it, except on that library's own page.

#### Scenario: A track's artist
- **WHEN** the person opens a track's menu and chooses Go to artist
- **THEN** the artist's page opens

## REMOVED Requirements

### Requirement: Smooth page transitions
**Reason**: The cross-fade and the poster morph made every page change wait for snapshots and an animation; pages now change at once beside the phone, and slide on phones ("Pages are kept on phones, changed at once elsewhere").
**Migration**: None: links and Back change pages without a view transition.
