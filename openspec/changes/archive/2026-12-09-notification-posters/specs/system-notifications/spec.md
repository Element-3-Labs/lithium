## ADDED Requirements

### Requirement: Posters and emoji in notifications
A notice about titles SHALL carry an image: the title's poster when it is about one title, or a preview of the first four posters side by side on a dark rounded card, ending with "+N" when more were added, when it is about several. Telegram SHALL send it as a photo with the text as caption, Discord and ntfy as an attachment, and email inline above the text. Slack and webhooks SHALL stay text and JSON. Titles without a poster SHALL be left out of the preview, and a notice with no poster at all SHALL go out as text. When the image can't be made or sent, the text SHALL still be delivered.

Every notice's title SHALL start with an emoji for its kind (for example 🍿 new movies, 📺 new episodes, 🎵 new music, ✅ download done, ⚠️ download failed) on chat channels, ntfy and email subjects.

#### Scenario: One new movie on Telegram
- **WHEN** a scan adds one movie that has a poster, and the server has a Telegram channel
- **THEN** Telegram receives a photo of the poster with the caption "🍿 1 new in Movies" and the movie's name

#### Scenario: Several new shows
- **WHEN** a scan adds six shows
- **THEN** the image is a preview of the first four posters ending with "+2", and the text lists them as today

#### Scenario: The poster is missing
- **WHEN** a new title has no poster
- **THEN** the notice is delivered as text, with its emoji
