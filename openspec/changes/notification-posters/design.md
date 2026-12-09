## Context

`notify::send` routes a `Notice` (title, body, link, item or library) to each person's channels; `channels::deliver` posts text per kind. Posters are files in the artwork store (`images::item_dir`), with resized variants; the `image` crate (jpeg, png, webp) is already a dependency.

## Decisions

- **`Notice.pictures: Vec<i64>`**: the item ids to picture, filled where the notice is made (`scanned`, `new_episodes` with the show, request available, and the channel tests). Empty: text only. Kept separate from `item`, which decides who may see it.
- **The image is made once per notice**, before routing, as JPEG bytes. One id: its poster at 480 px wide. Several ids: `preview.rs` draws up to four 240 × 360 posters with 16 px gaps and rounded corners on a #1c1c1f card, plus a "+N" tile drawn from a small bitmap digit font, so no font dependency is added. The image is made on a blocking thread.
- **Emoji** come from one `fn emoji(key, kind)` table. `library.new` picks by the library's kind: movies 🍿, shows 📺, music 🎵, else 🆕. The emoji is put in front of the title in `text()`, ntfy's Title header (as an RFC 2047 encoded word, which ntfy decodes), and the email subject. Devices and webhooks keep the bare title.
- **Uploads, not links**: the server usually has no public address, so images are uploaded as multipart (Telegram `sendPhoto`, Discord `files[0]`, ntfy PUT body with `Filename` and the text in `Message`). A failed photo send is retried once as text.
- **Telegram captions** hold 1024 characters; longer text is cut with "…".

## Risks / Trade-offs

- Bigger messages on every new title: one JPEG of at most about 150 KB per notice, made once and shared by every channel.
- Slack shows no image (incoming webhooks can't upload). Acceptable until Slack gets a bot token.
