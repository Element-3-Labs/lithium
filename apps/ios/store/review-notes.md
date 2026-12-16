# App Review notes

For App Store Connect → the version → **App Review Information**, for both apps (Lithium Media Player and Lithium Media Player TV). Fill in what's in `<…>` once the demo server runs. The passwords go in App Store Connect only: never in this file.

**Sign-in required:** yes
**User name:** `review`
**Password:** `<in App Store Connect>`

## Notes (copy from here)

Lithium is a player for a media server that people run themselves, on their own computer or NAS, with their own files. The app has no content of its own and no Lithium cloud account: it needs a server to connect to. We run a demo server for you.

HOW TO SIGN IN
1. Open the app and choose "Connect to a server".
2. Server address: <https://demo address>
3. User name and password: those in the sign-in fields above.

The demo library holds only films and music under open licences or in the public domain (Blender open films, Josh Woodward's CC BY songs). The server stays on during the review.

WHAT TO TRY
- Home, Movies and Music: play a film (Sintel) or an album. Music keeps playing with the screen locked, which is why the app uses background audio.
- Search, playlists, and Settings.

DELETING AN ACCOUNT
Settings > Account > Delete account. Please use this second account, so the first keeps working: user name "review-delete", password <in these notes, in App Store Connect>.

DISCOVER, REQUESTS AND DOWNLOADS
Discover shows information about films, shows and albums (from TMDB and MusicBrainz). A person can ask for a title, and the people who manage the server decide. The server, not the app, can download files with the BitTorrent protocol, and the app can play a file while the server receives it. Lithium comes with no source of files, no index and no links to content: none is included, suggested or set up by the app. The people who run a server can add their own sources in its settings, also from this app, and are responsible for having the rights.

AI ASSISTANT
Optional, and only there when the server's owner has set up an AI model. Before the first question, the app names the model, says what is sent, and asks for permission. The permission can be withdrawn in Settings > AI assistant. <Say whether the demo server has a model.>

PERMISSIONS
- Local network: to reach a media server at home.
- Microphone and speech recognition: only while the microphone button is pressed, for voice search and commands.

PRIVACY
No analytics, advertising or tracking. The app sends us something only when a person sends a feature request or an issue report. Policy: https://lithium.stream/privacy/

PAYMENTS
The app sells nothing and has no subscription or donation.

## The demo server

- A small VPS with Lithium Server behind HTTPS, on a public address. The app accepts plain HTTP, but a reviewer's network may not let an unusual port through.
- Libraries: the real files of the open films and music, not the two-second stand-ins of `apps/site/scripts/demo-media.sh`.
- Accounts: an owner nobody else uses; `review` and `review-delete`, role "Watches", with requests allowed so Discover can be tried.
- `review-delete` is made again after each review that used it.
- No indexer or other source is set up on it.

## Privacy answers in App Store Connect

They must match the apps' privacy manifests. Nothing is used for tracking.

| Data | Why | Linked to the person |
|---|---|---|
| Email address | Only if given in a feature request or issue report, to reply | Yes |
| Customer support | What the person wrote in it | Yes |
| Other diagnostic data | The diagnostic report, unless switched off | Yes |

The account holder answers the rest: age rating, content rights, EU trader status.
