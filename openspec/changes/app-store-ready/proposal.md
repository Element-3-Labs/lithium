## Why
The iPhone, iPad and Apple TV apps are to be sent to App Review. Some of what they do breaks the App Store's rules, and a reviewer has no server to open them with.

## What Changes
- **No donation in the phone, tablet and TV apps.** Sponsor Lithium stays on web pages and in the desktop app. Share Lithium stays everywhere it was.
- **Delete my account**, in Settings → Account, with the person's password. Until now only an admin could delete someone.
- **Permission before AI.** The first question to an AI model asks whether it may be sent, names the model and says what goes. It can be withdrawn in Settings. A model the server runs itself isn't asked about.
- **Privacy.** The iPhone app gets a privacy manifest and says why it uses the microphone; the Apple TV app declares what feedback sends; About links to the privacy policy, which now covers the apps.
- **Review notes** for App Store Connect, with the demo server's details to fill in. They say openly what Discover, Requests and downloads do.

## Impact
- Server: `DELETE /api/v1/me`; `on_server` on the assistant's models; the activity log keeps a line whose account is gone.
- Web, Apple TV, iOS project, website (privacy policy, catalog, pages, docs).
- Not covered: the demo server itself (needs a machine); App Store Connect's declarations (age rating, privacy answers, trader status), which are the account holder's.
