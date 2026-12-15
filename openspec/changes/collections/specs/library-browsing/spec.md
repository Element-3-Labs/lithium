## ADDED Requirements

### Requirement: Collections
A movies, shows or videos library SHALL have collections of its top-level titles, of three kinds:
- `auto`: a TMDB box set. A film matched to a box set SHALL join its collection in the film's library, made when the first film joins. A film rematched out of it SHALL leave, and an empty box set SHALL be deleted. A box set SHALL be listed only once it holds two titles the caller can see.
- `manual`: a list of titles an admin adds and removes, in the order added.
- `smart`: playlist rules, always held to the collection's library and its kind of title.

Admins SHALL make, rename, describe and delete collections, and edit a smart collection's rules. Only lists take titles by hand, and only top-level titles of the same library. Everyone who sees the library SHALL see its collections (an empty list or smart collection: admins only), each collection's titles, and the collections a title is in. The web UI SHALL show a library's collections in a row above its titles, a page per collection, and "Part of" on a title's page, each collection's name linking to its page; the Apple TV app SHALL show the same, without making or editing them.

#### Scenario: Films of a box set
- **WHEN** two films matched by TMDB belong to "The Matrix Collection"
- **THEN** their library lists "The Matrix Collection" with both films, ordered by year, and each film is "Part of" it

#### Scenario: A list made from a title
- **WHEN** an admin chooses "Add to collection…" on a film, then "New collection" named "Night favourites"
- **THEN** the film's page says "Part of Night favourites", and the library's Collections row shows it

#### Scenario: A smart collection fills itself
- **WHEN** an admin makes a smart collection in a movies library
- **THEN** it lists the library's films that match its rules, and no title of another library

#### Scenario: Only admins change collections
- **WHEN** a user who isn't an admin makes, edits or deletes a collection, or adds a title to one
- **THEN** the server answers 403

#### Scenario: A list takes only its library's titles
- **WHEN** an admin adds an episode, or a film of another library, to a list
- **THEN** the server refuses it, and adding to a box set or a smart collection answers 409
