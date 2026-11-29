# Design: add-user-profiles

## Storage

- Profile columns are added to `users` with plain `ALTER TABLE ADD COLUMN`.
- Email uniqueness is a partial unique index on `lower(email)`.
- Avatars live in `user_avatars(user_id, image, updated_at)`, which keeps the large blob out of every user query. It cascades on account deletion.
- Images are stored in SQLite (the owner asked for all state in SQLite). At about 50 KB per 512 px JPEG, a household's avatars are negligible.

## Avatar processing

- The upload is a raw body (`PUT` with `Content-Type: image/*`), which needs no multipart dependency.
- The body is capped at 10 MB. Decoding goes through `image::ImageReader` with `Limits` (at most 8000×8000 px and 512 MB of allocation), so a small compressed file can't expand into a huge image.
- Processing: centre-crop to a square, resize to 512 px with CatmullRom, encode JPEG at quality 85, all on a blocking thread.
- URL: `/api/v1/users/{id}/avatar?v=<updated_at>`. Because the URL carries the version, responses are cacheable as `immutable`.
- Who can read it:
  - the account itself;
  - admins;
  - local accounts, when the avatar belongs to a profile on the switcher.

## Languages

Files carry ISO 639-2 codes in both the bibliographic and terminology forms (`fre` and `fra`). Preferences are stored as given, and a small synonym table treats the two forms as equal. The server applies the audio preference in `decide`. The web player applies the subtitle preference when it first opens, since subtitle selection is already client side.

## PIN switching

- PINs are Argon2 hashes, like passwords. Setting or removing one needs the account password; admins can set one for others.
- A profile is switchable when it is a local account with a PIN. `add-parental-controls` extends this to kids profiles.
- `POST /auth/switch`:
  - requires a signed-in local session;
  - verifies the PIN (throttled per target account);
  - creates a session for the target and deletes the caller's session in one transaction, then sets the cookie.
- An account without a PIN can only be reached by signing in, so a child on the TV can't switch to a parent.
