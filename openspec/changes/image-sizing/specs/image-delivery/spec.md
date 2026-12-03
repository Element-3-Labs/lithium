## ADDED Requirements

### Requirement: Images sized for their slot and screen
Clients SHALL ask for server images at the width they are drawn at × the screen's pixel density, capped at 2. The server SHALL round a requested width up to one of 48, 96, 160, 240, 320, 480, 640, 960, 1280 or 1920 px and never upscale.

#### Scenario: A player cover on a Retina screen
- **WHEN** a 48 px cover is drawn on a 2x screen
- **THEN** the client asks for width 96 and receives an image at most 96 px wide

#### Scenario: A 3x phone
- **WHEN** a 160 px tile is drawn on a 3x screen
- **THEN** the client asks for width 320

### Requirement: WebP when the client accepts it
A resized server image (item artwork, person photo, avatar) SHALL be sent as WebP when the request's `Accept` includes `image/webp`, else as JPEG, with `Vary: Accept`. When WebP can't be made, the JPEG SHALL be sent.

#### Scenario: A browser that accepts WebP
- **WHEN** an image is requested with a width and `Accept: image/webp,*/*`
- **THEN** the response is `image/webp` and varies on `Accept`

#### Scenario: A client without WebP
- **WHEN** the same image is requested without `image/webp` in `Accept`
- **THEN** the response is `image/jpeg`

### Requirement: Avatars resized on request
`GET /users/{id}/avatar` SHALL accept `width`, resizing the stored photo to the bucket at or above it.

#### Scenario: A small avatar
- **WHEN** an avatar is requested with width 40
- **THEN** the image is at most 48 px wide
