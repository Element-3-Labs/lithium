## MODIFIED Requirements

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
