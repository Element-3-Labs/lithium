# parental-controls Specification

## Purpose
TBD - created by archiving change add-parental-controls. Update Purpose after archive.

## Requirements

### Requirement: Content ratings
Movies and shows SHALL carry an optional content rating, as displayed, and a minimum age derived from it. Unknown ratings are unrated.

Item responses SHALL include both. Admins SHALL be able to set a rating by hand with `PUT /api/v1/items/{id}/rating`, and return to the provider's rating with `DELETE`. Provider updates SHALL never replace a manual rating.

#### Scenario: Manual rating
- **WHEN** an admin rates an unrated home video movie `PG`
- **THEN** the item reports content rating `PG` with minimum age 8, and a metadata refresh keeps it

### Requirement: Kids profiles
Admins SHALL be able to give a `user` account a maximum age through `PATCH /api/v1/users/{id}` (`max_age`, null for no limit). Giving one to an owner or admin SHALL respond `400`.

For an account with a maximum age, in movies and shows libraries, every item SHALL be hidden whose minimum age, or its show's, is above the limit or unknown. This covers lists, search, item details, children, images, continue watching, media info, file streaming and playback. Hidden items respond `404`. Music and other libraries SHALL follow library access only.

#### Scenario: Kid sees age-appropriate content
- **WHEN** a kids profile limited to 12 lists a movies library holding a PG-13 movie, a PG movie and an unrated movie
- **THEN** only the PG movie is listed, and the PG-13 movie's file stream responds `404`

#### Scenario: Episodes follow their show
- **WHEN** a kids profile opens a TV-Y7 show
- **THEN** its seasons and episodes are visible

### Requirement: Kids profiles on shared devices
Kids profiles SHALL appear in `GET /api/v1/profiles` even without a PIN. Switching to a kids profile without a PIN SHALL need no PIN.

#### Scenario: Switch to a kid on the TV
- **WHEN** a parent's TV switches to a kids profile that has no PIN
- **THEN** the switch succeeds without a PIN
