## 1. Server: email delivery
- [ ] 1.1 Add `lettre` (latest 0.11, `default-features = false`, `tokio1`, `tokio1-rustls`, `smtp-transport`, `builder`, `hostname`), pinned; note the clean-build cost. Verify: `cargo build` timing before and after.
- [ ] 1.2 Migration: `email_settings`, `email_codes`, `users.email_verified_at`, `users.pending_email`, setting `email_codes` (default on). Verify: migration test on a copy of an existing database.
- [ ] 1.3 `email.rs`: settings (password through `share/secrets.rs`), send with timeout, text and HTML templates. Verify: unit test of the templates (no remote URLs), integration test against a local SMTP test server (e.g. a tiny in-process SMTP sink).
- [ ] 1.4 Server settings API: Email section, `password_set`, keep-on-omit, test email. Verify: tests.

## 2. Server: codes
- [ ] 2.1 `api/email_codes.rs`: request (always `202`, background send), verify (sign-in session or reset grant), password reset (sign out others). Verify: integration tests below.
- [ ] 2.2 Limits: 5 tries per code, 3 sends per account and 10 per IP per 15 minutes, wrong codes through `auth::Throttle`. Verify: tests.
- [ ] 2.3 Verification: changing one's own email sends a code (`pending_email`), confirm endpoint, admin-set emails verified. Verify: tests.

## 3. Web
- [ ] 3.1 Sign-in page: "Email me a code" (login field, then a 6-digit field with paste support), "Forgot password" (code, then new password). Verify: e2e.
- [ ] 3.2 Settings → profile: email verification (send code, enter it), status. Users list: verified mark. Verify: e2e.
- [ ] 3.3 Server settings → Email: the fields, Advanced timeout, Send test email with the error shown. Verify: e2e against the SMTP sink.

## 4. Apple TV
- [ ] 4.1 Sign-in: "Email me a code" with a 6-digit entry usable with the remote. Verify: simulator run.

## 5. Tests
- [ ] 5.1 Integration: unknown and unverified accounts get the same `202` and no email; code works once; expired code fails; 5 wrong tries kill the request; 4th send in 15 minutes gets `429`; IP limit; reset signs out other sessions; settings never return the SMTP password; setting off or email not set up gives `404`; remote accounts excluded.
- [ ] 5.2 e2e (Chrome): set up email against the sink, request a code as alex, read it from the sink, sign in; reset a password the same way.
