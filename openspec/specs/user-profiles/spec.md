# user-profiles Specification

## Purpose
TBD - created by archiving change add-user-profiles. Update Purpose after archive.

## Requirements

### Requirement: Avatar
A user SHALL be able to upload a photo with `PUT /api/v1/me/avatar`: a raw JPEG, PNG or WebP body of at most 10 MB. Admins SHALL be able to do the same for any account at `/api/v1/users/{id}/avatar`.

The server SHALL:
- centre-crop the photo to a square, resize it to 512 px, and store it in the database;
- respond `204`;
- respond `400` to an image it can't decode or that exceeds 8000 px on a side, and `413` to a larger body.

`DELETE` on the same routes SHALL remove the photo. Account responses SHALL carry `avatar_url`, which changes whenever the photo changes. Fetching the URL SHALL return the JPEG with long-lived caching.

Without an uploaded photo, an account with an email SHALL still carry an `avatar_url`. Fetching it SHALL return the email's Gravatar, fetched by the server (SHA-256 of the trimmed, lowercased email), kept for a day, or `404` when the email has none. Without a photo or an email, `avatar_url` SHALL be null.

#### Scenario: Upload a photo
- **WHEN** a user uploads a 1200×800 PNG
- **THEN** their `avatar_url` returns a 512×512 JPEG

#### Scenario: Not someone else's photo
- **WHEN** a `user` puts an avatar for another account
- **THEN** the server responds `403`

#### Scenario: Gravatar without an upload
- **WHEN** an account with an email that has a Gravatar has no uploaded photo
- **THEN** its `avatar_url` returns that Gravatar

#### Scenario: No Gravatar
- **WHEN** an account's email has no Gravatar and no photo was uploaded
- **THEN** fetching its `avatar_url` responds `404`

### Requirement: Email
Accounts SHALL have an optional email, set through `PATCH /api/v1/me` or `PATCH /api/v1/users/{id}` (admins). An empty string SHALL clear it.

The email SHALL be validated: at most 254 characters, one `@`, no spaces, a dot in the domain. It SHALL be unique on the server, ignoring case (`409` otherwise). Remote accounts SHALL NOT have one (`400`).

The email SHALL be returned only to the account itself and to admins. No email is sent by this change.

#### Scenario: Email taken
- **WHEN** a user sets an email that another account uses with different capitals
- **THEN** the server responds `409`

### Requirement: Language preferences
Accounts SHALL have:
- `audio_language`: optional, ISO 639-2;
- `subtitle_mode`: `off`, `forced` (default) or `always`;
- `subtitle_language`: optional.

Users set them through `PATCH /api/v1/me`. Clients SHALL use the subtitle preference when choosing initial subtitles.

#### Scenario: French subtitles always
- **WHEN** a user with `subtitle_mode` `always` and `subtitle_language` `fre` opens a file with French subtitles
- **THEN** the player starts with the French subtitles shown

### Requirement: Profile PIN
A local user SHALL be able to set a PIN of 4 to 8 digits with `PUT /api/v1/me/pin`, and remove it with `DELETE /api/v1/me/pin`. Both require the account password; a wrong password responds `403`.

Admins SHALL be able to set or clear a PIN through `PATCH /api/v1/users/{id}`. Only a hash SHALL be stored. Account responses SHALL include `has_pin`.

#### Scenario: PIN needs the password
- **WHEN** a user sets a PIN with a wrong password
- **THEN** the server responds `403` and no PIN is set

### Requirement: Profile switching
`GET /api/v1/profiles` SHALL list the local accounts that can be switched to on a shared device: those with a PIN. For each it SHALL return the id, display name, avatar URL and `has_pin`, and never emails. Only local accounts may call it; others get `403`.

`POST /api/v1/auth/switch` with a `user_id` and the PIN, from a signed-in local session, SHALL:
- check that the target is switchable;
- verify the PIN;
- replace the caller's device session with a new session for the target, returned like sign-in, cookie included.

A non-switchable target or a wrong PIN SHALL respond `401` and leave the caller signed in. After 10 wrong PINs for one account within 15 minutes, switching to it SHALL respond `429`.

#### Scenario: Switch on the TV
- **WHEN** a signed-in device switches to Sam with Sam's PIN
- **THEN** it receives a session for Sam, and the previous token is rejected

#### Scenario: No PIN, no switching
- **WHEN** a device tries to switch to an account without a PIN
- **THEN** the server responds `401`

### Requirement: Library access per person
Admins SHALL be able to read and replace the libraries a `user` account can see with `GET` and `PUT /api/v1/users/{id}/libraries` (`library_ids`). Owners and admins see every library, so setting theirs SHALL respond `400`. Unknown library ids SHALL respond `400`. Users SHALL get `403`.

#### Scenario: Grant from the person
- **WHEN** the owner sets Sam's libraries to Movies and Music
- **THEN** Sam's library list contains exactly Movies and Music

### Requirement: Keep finished titles in Later
A person SHALL be able to keep finished titles in their Later playlist (`keep_finished_in_later`, off by default), from their settings under Advanced.

#### Scenario: Kept
- **WHEN** someone who keeps finished titles watches a movie in their Later to the end
- **THEN** it stays in their Later
