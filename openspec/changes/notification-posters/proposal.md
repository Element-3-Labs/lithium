## Why

Notifications about new titles are plain text ("3 new in Movies: A, B, C"). In Telegram, Discord or an email, a poster says at a glance what arrived, and an emoji says what kind of news it is. Today nothing is sent but text.

## What Changes

- Notices about titles carry their artwork:
  - **One title** (a new movie, a show's new episodes, a request now available): its poster. Downloads stay text: a download isn't tied to a title until it is imported.
  - **Several titles** (one scan added many): a **preview**, the first four posters side by side on a dark rounded card, like a library's thumbnail. With more than four, a "+N" ends the row.
- Each channel shows it the way it can:
  - **Telegram**: a photo with the text as its caption (`sendPhoto`, uploaded).
  - **Discord**: the image attached to the message.
  - **ntfy**: an attachment.
  - **Email**: the image inline, above the text.
  - **Slack** incoming webhooks can't take files: text only.
  - **Webhooks** get the item ids in their JSON, as now.
  - **Devices** show what they show today.
- Every notice's title starts with an emoji for its kind, in chat channels, ntfy and email subjects. For example: 🍿 new movies, 📺 new episodes or shows, 🎵 new music, 🎉 request available, ✅ download done, ⚠️ download failed or stalled, 🙋 new request, 🚫 request declined, 🔗 shared with you, 🆕 update available, 🩺 server problem.
- "Send a test" on a channel shows the format: 🔔 and a preview of the latest titles.
- When the poster can't be read or the image upload fails, the text still goes out, with no image.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `system-notifications`: notices carry a poster or a preview, and an emoji per kind.

## Impact

- `crates/lithium-server/src/notify/` (`mod.rs` Notice gets the items to picture; `sources.rs` fills them; `channels.rs` sends images and emoji; a new `preview.rs` draws the preview with the `image` crate already in use).
- Reads posters from the artwork store (`metadata/images.rs`), never from the network at send time.
- Server tests in `tests/it/` against the local receivers that stand in for Telegram, Discord and ntfy.
- No UI change, so no e2e script; the delivery test covers it (per AGENTS.md the e2e rule is for features people walk in Chrome).
