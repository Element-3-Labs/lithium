## Why
People without an uploaded photo only show an initial, even when they have a Gravatar for their email.

## What Changes
- Without an uploaded photo but with an email, `avatar_url` points to the account's avatar route, which serves the email's Gravatar, fetched by the server (so clients never see the email's hash and Gravatar never sees who looks), or `404` when there is none (clients then show the initial).
- The photo picker offers "Remove" only for an uploaded photo.
- The players' seek-bar styles move to the global stylesheet, so the trailer player's seek bar is styled like the video player's.

## Capabilities
### Modified Capabilities
- `user-profiles`: Avatar falls back to Gravatar.

## Impact
Server `api/avatars.rs`, the avatar URL in `auth.rs`, `api/home.rs`, `api/requests.rs`; web `AvatarPicker`, `styles.css`, `MediaPlayer`.
