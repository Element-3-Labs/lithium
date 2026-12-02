## Why
Some people have no other signed-in device, forget passwords, or are on a TV with nobody around to approve. A one-time code sent to their verified email signs them in without a password, and the same flow resets a forgotten one. Lithium sends no email today: accounts have an optional, unverified `email`.

## What Changes
- Server settings get an **Email** section (admins): SMTP host, port, security (TLS, STARTTLS, none), username, password (encrypted at rest, never returned), from address, and **Send test email**. Without it, everything email-related stays hidden.
- The sign-in screen offers **Email me a code**: the person enters their username or email; the server emails a 6-digit code, valid 10 minutes, single use, stored hashed. The reply never says whether an account exists.
- A valid code creates a device session. **Forgot password** uses the same code to set a new password (and signs out other devices).
- Emails become verified: adding or changing your own email sends a code to the new address; an admin setting someone's email marks it verified (admins can already reset passwords). Existing emails start unverified, and Settings asks to verify them.
- Limits: 5 tries per code; sends rate-limited per account and per IP.
- Admins can turn email codes off for the server; on by default once email is set up.
- Plain-text and HTML emails with the server name, the code, the device and the time; no images loaded from elsewhere, no tracking.

## Capabilities

### New Capabilities
- `email-delivery`: the server's SMTP settings, the test email and the message format.
- `email-sign-in`: codes by email to sign in and to reset a password, and email verification.

### Modified Capabilities
- `user-auth`: sign-in by email code and password reset; the server setting.
- `user-profiles`: Email becomes verified; changing it sends a code.

## Impact
- Server: a new dependency (`lettre`, async with rustls), `email.rs` (settings, sending, templates), `api/email_codes.rs`, `api/server_settings.rs` (SMTP section), `api/me.rs` / `users.rs` (verification), a migration, `share/secrets.rs` reused for the SMTP password.
- Web: sign-in page, forgot password, Settings → profile (verify email), server settings → Email.
- Apple TV: the sign-in screen offers the code (typing 6 digits with the remote).
