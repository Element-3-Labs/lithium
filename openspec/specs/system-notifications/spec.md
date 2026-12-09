# system-notifications Specification

## Purpose
What a device shows by itself: system notifications for playback and casting, and how the server's notices look when they reach it (posters, emoji).

## Requirements

### Requirement: System notifications, set per device
The app SHALL show system notifications only after the user turns them on for this device (granting the system's permission), only for the groups left on (Playback, and Casting), and by default only while the app isn't in front; an "Always" choice SHALL show them in front too. Downloads, new titles and requests SHALL no longer be device groups: they reach this device as the person's notifications when it is added as a "This device" channel (see `notifications`).

#### Scenario: A new song while the app is in the background
- **WHEN** notifications are on and the next song starts while Lithium isn't in front
- **THEN** a notification shows the song's title, with its artist and album

#### Scenario: In front
- **WHEN** the same happens while Lithium is in front and "Always" isn't chosen
- **THEN** no notification shows

#### Scenario: A group turned off
- **WHEN** the Playback switch is off
- **THEN** new songs show no notification, and casting still does

#### Scenario: Permission refused
- **WHEN** the system refuses the permission as notifications are turned on
- **THEN** they stay off and the app says how to allow them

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
