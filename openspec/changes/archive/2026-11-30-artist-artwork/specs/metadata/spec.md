## MODIFIED Requirements

### Requirement: Images
Matched posters and backdrops SHALL be downloaded once into the data directory. `GET /api/v1/items/{id}/images/{poster|backdrop}` SHALL serve them to users who can see the item, with a long-lived cache header. With `?width=N` the server SHALL return a JPEG resized to the smallest of 160, 320, 480, 640, 960, 1280 or 1920 pixels wide that is at least N (or the largest), and SHALL cache each resized variant on disk. A missing image SHALL respond `404`. An artist without a poster of its own SHALL list as its `poster_url` the poster of its newest album (by release date, then most recently added) that has one.

#### Scenario: Thumbnail for a TV grid
- **WHEN** a client requests a poster with `width=300`
- **THEN** it receives a 320-pixel-wide JPEG, and a second request is served from the cache

#### Scenario: Artist shows its newest album
- **WHEN** a music library has `Daft Punk/Discovery/…` and Discovery has a cover, but Daft Punk has no picture
- **THEN** Daft Punk's `poster_url` is Discovery's poster URL, and fetching it returns the cover
