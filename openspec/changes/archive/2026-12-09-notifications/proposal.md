# Proposal

## Why

Lithium only notifies through the app open on a device: a desktop or browser pop-up, built by that app from server events. Close the app and nothing reaches you. Your request arriving, a new episode of your show, or a failed download (for admins) should reach the person wherever they are: Telegram, Discord, email, their phone. Each person should choose what they get and where.

## What Changes

- **Notifications, chosen per person.** A main switch, and a switch per notification:
  - for everyone:
    - a request accepted, declined or available;
    - a new episode of a show you watch;
    - new titles in the libraries;
    - something shared with you (a playlist, an invitation);
  - for admins:
    - a new request;
    - a download done or failed;
    - a server problem (a failed scan or sync, a share offline, storage almost full);
    - an update available.
- **Channels, each person's own:** Telegram, Discord, Slack, Email, ntfy, Webhook and **This device**.
  - Each channel can be turned off.
  - Each channel can override any notification: same as default, on or off.
  - Each channel has a **Test** button and shows its last error.
- **Email** goes through an SMTP server that an admin sets once (Server settings → Email). Each person gives their own address.
- **The server sends**, so notifications arrive with no app open. Channel secrets (bot tokens, webhook URLs, the SMTP password) are sealed on the server and never sent back.
- **This device** becomes a channel. It replaces the per-device group switches of the existing system notifications.
  - The playback and casting pop-ups stay on the device as they are.
  - **BREAKING (settings):** the per-device download, library and request switches are removed. Those alerts now follow the person's notification settings, and this device is added as a channel.

## Capabilities

### New Capabilities
- `notifications`: what each person can be notified of, their switches, their channels and per-channel overrides, delivery from the server, and the admins' email server.

### Modified Capabilities
- `system-notifications`: its device groups shrink to Playback and Casting. Downloads, new titles and requests come through "This device" instead.

## Impact

- **Server:**
  - a migration (`users.notifications`, a `notification_channels` table);
  - a `notify` module (the catalog, the rule, the senders, the event-bus listener);
  - new endpoints: `/me/notifications`, `/me/channels…`, `/server/email…`;
  - daily checks for storage and Lithium updates;
  - a new dependency, `lettre` (SMTP).
- **Web:**
  - a Settings → Notifications page;
  - a Server settings → Email page;
  - `SystemNotifications.tsx` shows server notifications for "This device";
  - the old group switches leave Settings → Account.
- **Docs:** a new site page on notifications and channels.
- **PRD:** W8 (Settings), W9 (System: health checks, updates), G2 (everything in one platform, no external notifier needed), G3 (works with defaults; expert fields under Advanced), G13 (usable with a D-pad).

## Non-goals

- WhatsApp: it needs Meta's Business API, a business account and approved templates.
- Quiet hours, digests and batching beyond one summary per library scan.
- Per-library choices for "new in libraries".
- Retrying a failed delivery more than once: the channel shows its last error.
- Notification channels as addons: they deliver messages and point at no content source, so they live in the core.
