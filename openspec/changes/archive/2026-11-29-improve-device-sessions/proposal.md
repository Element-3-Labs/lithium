# Proposal: improve-device-sessions

## Why

Settings → Devices fills up with entries that look identical ("Web browser", "Unnamed device"):
- every sign-in adds a session, even from a browser that already has one;
- sessions never expire;
- clients that send no name get a generic one.

The owner can't tell which entry is which.

## What Changes

- **Names:** when a client gives no device name, it is derived from its User-Agent ("Chrome on macOS", "Safari on iPhone", "Lithium app on tvOS").
- **No duplicate sessions:** signing in again from a browser that still holds a session for the same account replaces that session.
- **Expiry:** sessions unused for 90 days expire. They are removed at startup and whenever they are presented.
- **Sign out everywhere else:** `DELETE /api/v1/me/devices` signs out every other device of the account, with a button in Settings → Devices.

## Capabilities

### Modified Capabilities
- `user-auth`: device sessions are named, replaced, expired, and can all be revoked at once.
