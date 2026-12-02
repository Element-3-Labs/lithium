## Context
- Sessions: `sessions(user_id, name, token_hash, created_at, last_used_at)`, created by `auth::create_session`; tokens are random (`auth::new_token`), stored as `token_hash`.
- Live events: `EventBus::publish_to(&[session_id], kind, data)` already sends to chosen sessions' WebSocket connections.
- Throttling: `auth::Throttle` counts failures per username (10 in 15 min → `429`).
- Similar flows: link codes (`api/links.rs`: a signed-in device creates a code, the new one claims servers) and nearby asking (LAN only, 4-digit matching code, accept on the other app).
- Kids profiles: local accounts with `max_age`; they usually sign in through the profile switcher (PIN) on a shared device.

## Goals / Non-Goals
**Goals:** sign in on a new device with one tap on a device already signed in; works on TV; works away from home; no password typed; no new secret the person must remember.
**Non-Goals:** signing in to several servers at once (link codes do that); signing in without any other device (that's email codes, a separate change); push notifications to devices whose app isn't open.

## Decisions

### Flow
1. New device: `POST /api/v1/auth/requests {login, device_name?}` (no auth). The server always answers `202 {request_id, poll_secret, code, expires_at}`, whether or not the account exists (no enumeration). `code` is two digits shown big on the new device.
2. If the account exists, is `local`, the method is on and the throttle allows: the server stores the request and publishes `sign_in.request {id, device, ip, place, code_choices}` to that account's live sessions (for kids: to admins' sessions, see below). `code_choices` holds the real code and two decoys.
3. Signed-in device: a dialog "Edgar's MacBook wants to sign in as Edgar, from 192.168.1.20 · Is the number on that screen 47?" with the three numbers as buttons and Deny. Picking the right number approves (`POST /api/v1/auth/requests/{id}/approve {code}`); a wrong number denies and counts as a failure. Deny: `POST …/deny`.
4. New device: long-polls `POST /api/v1/auth/requests/{id}/wait {poll_secret}` (up to 25 s per call, then again). On approval it receives `{token, user}` and the session cookie, exactly like `/auth/login`.

Why pick-the-number instead of "check the code matches": approving needs reading the new screen, which defeats "just tap Allow" fatigue and phishing by a request sent from far away (the attacker can't make the code appear on the victim's screen). Why long-poll: works through any proxy, no WebSocket needed on the not-yet-signed-in device, easy on TV.

### Delivering the session
- The session is created at approval, bound to the request, and handed out once to whoever presents the `poll_secret` (32 random bytes, stored hashed). Knowing the username or the request id is not enough. After hand-out the request is deleted.
- The session's name: the device name sent by the new device, else the User-Agent rule ("Chrome on macOS").

### Limits
- A request expires after 2 minutes; at most 3 open requests per account; per IP at most 10 requests in 15 minutes (`429 Retry-After`), reusing `Throttle` keyed by `ip:<addr>` and by username.
- A wrong number or a deny counts as a sign-in failure for that username (same `Throttle`).
- A request whose account has no live session still answers `202`, then expires: the new device says "No device answered. Use your password or a code by email."

### Who approves
- Only sessions of the same account. An admin cannot approve someone else's request (that would be impersonation), except:
- Kids profiles (`max_age` set): their requests go to admins' sessions only, not the kid's own devices, so a child can't let a stranger in; the prompt says "for Léa's profile". Kids can still use the profile switcher on shared devices.
- Remote (federated) accounts can't use it: they have no local sign-in.

### Audit
`sessions.approved_by` (session name at approval time) and `sessions.approved_at`; device management shows "Approved from Edgar's iPhone, 2 Dec".

### Server setting
`sign_in_approval` (on by default) in server settings; off hides the option and the endpoints answer `404`.

### Relation to link codes and nearby
- Sign-in screen order: **Ask my other devices** (primary on TV), password, "Use a code from another device" (link code, for several servers at once).
- Nearby asking stays for the connect step when no server is known yet (LAN).

## Risks / Trade-offs
- Threats:
  - Enumeration: `202` for every login, identical shape and timing (the request is stored only when the account exists, but the reply doesn't say).
  - Brute force of the session: the session only leaves with the `poll_secret`; codes are only for the human check.
  - Phishing an approval (attacker starts a request hoping the victim taps Allow): the victim must pick the number shown on the attacker's screen, which they can't see; wrong picks deny and throttle.
  - Prompt spam: per-IP and per-account limits, max 3 open; Deny ends.
  - Session fixation: the session is created server-side at approval, never chosen by the client.
  - Replay: one-time hand-out; request deleted afterwards; expires in 2 minutes.
  - Stolen signed-in device: it could approve new devices; same as it already being signed in. Device management lists approvals and can revoke.
- Prompt only reaches devices with the app open (WebSocket). Acceptable: the person is at the new device and can open the app on the phone. Push notifications are a later change.
- `place` (approximate location) from IP is out of scope: Lithium has no geo-IP data; show the IP, and "on this network" when it's private.

## Migration Plan
Migration adds `sign_in_requests(id, user_id NULL, login, device_name, ip, code, poll_secret_hash, session_id NULL, created_at, expires_at)`, `sessions.approved_by`, `sessions.approved_at`, and the setting (default on). Expired rows are deleted by the existing session cleanup.

## Open Questions
- Should admins be able to approve sign-ins for any adult account (household help desk)? Proposed: no.
