## 1. Server

- [x] 1.1 `Notice.pictures` and `emoji()`; fill `pictures` in `scanned`, `new_episodes` and request available; test messages picture the latest titles
- [x] 1.2 `notify/preview.rs`: one poster, or the four-poster preview with "+N"; unit test for its size and layout
- [x] 1.3 `channels.rs`: Telegram `sendPhoto`, Discord file, ntfy attachment, email inline image; text when there's no image, and one text retry when the image send fails
- [x] 1.4 Emoji in chat text, ntfy title and email subject

## 2. Checks

- [x] 2.1 `tests/it/` notifications module: Telegram gets a photo with the emoji caption; six titles make a preview; a missing poster sends text
- [x] 2.2 `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`
- [ ] 2.3 Try it live on a test server with a Telegram bot the user provides
