## ADDED Requirements

### Requirement: Share Lithium from the app
The app SHALL offer a "Share Lithium" dialog from the profile menu (after Sponsor Lithium), the phone's You page and the About page, except on TVs. It SHALL share `https://lithium.stream/` with a one-line pitch: a "Copy link" button that confirms with "Copied", a "Share…" button where the device has a share sheet, and links to each network's own share page (X, Facebook, LinkedIn, Reddit, Bluesky, WhatsApp, Telegram, email), opened outside the app.

#### Scenario: From the profile menu
- **WHEN** a person opens the profile menu and chooses Share Lithium
- **THEN** the dialog opens, its links carry `https://lithium.stream/` and the pitch

#### Scenario: Copy the link
- **WHEN** they choose Copy link
- **THEN** the address is on the clipboard and the button says Copied

#### Scenario: Not on a TV
- **WHEN** the app runs in TV mode
- **THEN** neither the menu, the You page nor About offer Share Lithium
