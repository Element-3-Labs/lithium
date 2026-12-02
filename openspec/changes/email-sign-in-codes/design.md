## Context
- `users.email` exists (optional, unique ignoring case, validated by `auth::validate_email`), returned only to the account and admins; nothing sends email.
- Secrets at rest: `share/secrets.rs` (ChaCha20-Poly1305 with `<data dir>/secrets.key`, mode 0600) already encrypts network-share passwords; the API returns `password_set`, never the password.
- Sessions and throttling as in `auth.rs` (`create_session`, `Throttle`).
- The approval change (`approve-sign-in`) adds the "Ask my other devices" option; this one adds a third.

## Goals / Non-Goals
**Goals:** passwordless sign-in and password reset through email, on servers whose owner sets up SMTP; no account enumeration; nothing that works without a verified address.
**Non-Goals:** sending through a Lithium-run relay or third-party API (content-neutral, self-hosted: the owner's own mailbox); magic links (a code works on TV and across devices, a link opens on the wrong device); notifications by email (could reuse this later).

## Decisions

### SMTP library: `lettre`
`lettre` (0.11 line, MIT/Apache-2.0) is the maintained Rust SMTP client: async with `tokio1`, TLS through `rustls` (already in the tree through `reqwest`, so no OpenSSL), STARTTLS and implicit TLS, `PLAIN`/`LOGIN` auth, and a MIME builder for text plus HTML. Features: `default-features = false, ["tokio1", "tokio1-rustls", "smtp-transport", "builder", "hostname"]`, pinned to the latest 0.11 release at implementation. Build cost: a few extra crates on top of rustls (measured in task 1.1, expected a few seconds of clean build). Alternatives: `mail-send` (smaller user base), hand-written SMTP (no).

### Settings
`email_settings` row (single): host, port (default 587), security (`starttls` default, `tls`, `none` with a warning), username, password (encrypted with `secrets.rs`), from address (validated), from name (default the server name). `GET` returns `password_set`; omitting the password keeps it. **Send test email** sends to the admin's own verified address (or an address typed once) and returns the SMTP error text on failure. Advanced: timeout (default 20 s).

### Codes
- `POST /api/v1/auth/email-code {login, purpose: sign_in|reset}` always answers `202 {request_id}` with "If this account has a verified email, a code was sent", same timing (sending happens in the background).
- A code is 6 random digits, stored as `SHA-256(request_id ‖ code)`; valid 10 minutes; single use; a new request for the same account replaces the previous one.
- `POST /api/v1/auth/email-code/verify {request_id, code, device_name?}` → for `sign_in`, `{token, user}` and the cookie like `/auth/login`; for `reset`, a short-lived reset grant, then `POST /api/v1/auth/password-reset {grant, password}` sets the password, signs out every other session and signs this one in.
- Limits: 5 wrong tries per code (then the code is dead); per account at most 3 sends per 15 minutes; per IP at most 10 sends per 15 minutes (`429 Retry-After`); wrong codes count as failed sign-ins (`Throttle`).

### Verification
- `users.email_verified_at`. Changing your own email sends a code to the new address; it's stored as `pending_email` until confirmed, so the old verified address keeps working meanwhile.
- An admin setting or changing someone's email marks it verified: admins can already set passwords, so this gives them nothing new.
- Existing emails start unverified (we can't know who typed them); Settings shows "Verify your email to sign in with a code". Admins see who's verified in the user list.
- Only verified addresses receive sign-in or reset codes.

### Emails
Text and HTML parts; subject "Your Lithium code: 123 456"; body: server name, the code in big type, what it's for, the requesting device name and IP, the time, "If this wasn't you, ignore this email; your password hasn't changed." No remote images, no links with tracking, the server's own address only if public.

### Server setting
`email_codes` (on by default, effective only when email is set up). Off hides the option; endpoints `404`.

## Risks / Trade-offs
- Threats:
  - Enumeration: identical `202` and timing for every login; sending is asynchronous.
  - Brute force: 1,000,000 codes, 5 tries per code, 3 codes per 15 minutes per account, plus the sign-in throttle.
  - Phishing a code ("tell me the code you got"): the email says what the code is for and never to share it.
  - Mailbox compromise: equals password reset elsewhere; reset signs out other sessions.
  - Replay: single use, replaced by a newer code, 10-minute expiry.
  - Session fixation: sessions created server-side on success.
  - Email bombing someone: per-account and per-IP send limits.
  - SMTP password leak: encrypted at rest, never returned, not logged.
- Deliverability depends on the owner's mailbox (SPF/DKIM of their domain); the test email surfaces errors.

## Migration Plan
Migration adds `email_settings`, `email_codes(request_id, user_id, purpose, code_hash, tries, created_at, expires_at)`, `users.email_verified_at`, `users.pending_email`, and the setting. Existing emails: `email_verified_at` NULL.

## Open Questions
- Allow sign-in by code for admin accounts? Proposed: yes, same as everyone; an admin can turn the method off for the server.
