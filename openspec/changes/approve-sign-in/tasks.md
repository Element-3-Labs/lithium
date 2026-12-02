## 1. Server
- [ ] 1.1 Migration: `sign_in_requests`, `sessions.approved_by` / `approved_at`, server setting `sign_in_approval` (default on). Verify: migration test on a copy of an existing database.
- [ ] 1.2 `api/sign_in_requests.rs`: create (always `202`, same shape and timing), approve with code, deny, wait (long-poll 25 s, one-time hand-out with the poll secret), cleanup on expiry. Verify: integration tests below.
- [ ] 1.3 Targeting: send `sign_in.request` with `EventBus::publish_to` to the account's sessions, or to admins' sessions for a kids profile; send `sign_in.closed` when answered or expired. Verify: test that only the right sessions get the event.
- [ ] 1.4 Limits: per-IP and per-account throttling with `auth::Throttle`, max 3 open per account, wrong code counts as a failed sign-in. Verify: tests.
- [ ] 1.5 Device list: return `approved_by` / `approved_at`. Verify: test.

## 2. Web
- [ ] 2.1 Sign-in page: "Ask my other devices" (username or email field, then a waiting screen with the big two-digit code and a cancel), password below, link code after. Verify: e2e.
- [ ] 2.2 Approval prompt on every signed-in page (like `NearbyPrompt`): device, IP, three numbers, Deny; D-pad usable; closes when answered elsewhere. Verify: e2e and keyboard check.
- [ ] 2.3 Device management shows "Approved from …". Server settings: the on/off switch. Verify: e2e.

## 3. Apple TV
- [ ] 3.1 `sign-in.tsx`: "Ask my other devices" first, waiting screen with the code, focus order for the remote. Verify: simulator run.

## 4. Tests
- [ ] 4.1 Integration: unknown account answers like a real one; kids requests reach admins only; wrong code denies and throttles; another account can't approve (`404`); no hand-out without the poll secret; one-time hand-out; expiry after 2 minutes; 11th request from an IP gets `429`; setting off gives `404`; remote accounts excluded.
- [ ] 4.2 e2e (Chrome): two browser contexts as alex; the second asks, the first picks the right number, the second is signed in and appears in the device list as approved.
