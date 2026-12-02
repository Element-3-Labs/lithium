## Why
Signing in to a server means typing a password, which is slow on a phone and painful on a TV remote. Most people already have a device signed in to that server: it can vouch for the new one. The existing ways to do that need the new device to fetch a code from the old one (link codes) or to be on the same network (nearby), so they don't cover "I'm at a friend's TV" or "my phone is in my pocket".

## What Changes
- The sign-in screen (web, desktop, Android, Apple TV) offers **Ask my other devices** next to the password: the person enters their username or email, and every signed-in session of that account is asked "<device> wants to sign in as <name> · Allow / Deny", with a matching code shown on both screens.
- Allowing creates a normal device session for the waiting device and hands it over through the server, so it works anywhere the server is reachable, not only on the local network.
- Requests expire after 2 minutes, a refusal ends them, and requests are rate-limited per account and per IP with the existing sign-in throttling.
- Kids profiles are approved from an admin's devices, never their own.
- Device management shows how a session was approved ("Approved from Edgar's iPhone").
- Admins can turn the method off for the server (on by default).
- Link codes and nearby asking stay: link codes hand over several servers at once, nearby works with no server reachable yet; the sign-in screen points to them where they fit.

## Capabilities

### New Capabilities
- `sign-in-approval`: asking a signed-in device to approve a new sign-in, the prompt, the hand-over, limits and audit.

### Modified Capabilities
- `user-auth`: sign-in offers approval next to the password; sessions record how they were approved; the server setting.
- `device-linking`: the sign-in screen's relation to link codes and nearby asking.

## Impact
- Server: new `api/sign_in_requests.rs`, a migration (requests table, `sessions.approved_by`, setting), `auth.rs` (throttle reuse), `events.rs` (`publish_to` the account's sessions).
- Web: `pages/login.tsx`, a global approval prompt (like `NearbyPrompt`), device management, server settings.
- Apple TV: `apps/appletv/src/app/sign-in.tsx`.
- Desktop and Android shells: none (they run the web UI).
