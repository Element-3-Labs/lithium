## ADDED Requirements

### Requirement: Share the website
The website SHALL offer a "Share Lithium" dialog from a header icon button, the phone menu and the footer. It SHALL share the address of the page it's opened on, without query or hash, with that page's title (the product pitch on the home page): "Copy link", "Share…" where the browser has a share sheet, and links to each network's own share page (X, Facebook, LinkedIn, Reddit, Bluesky, WhatsApp, Telegram, email). No network's script SHALL load. Escape SHALL close it and return focus to what opened it.

#### Scenario: From a docs page
- **WHEN** a visitor on `/docs/?from=x#top` opens Share from the header
- **THEN** its links carry `/docs/` without the query or hash

#### Scenario: On a phone
- **WHEN** a visitor opens the phone menu
- **THEN** it offers Share Lithium, and the menu scrolls when taller than the screen

### Requirement: Header actions
The website header SHALL end with a primary Download button. Search, feedback, share and donate SHALL be icon buttons that name themselves in a tooltip on hover and on keyboard focus, and to screen readers. The version pill SHALL show the version number without "-beta". The header SHALL fit without overflow from 1024px wide.

#### Scenario: A tooltip on focus
- **WHEN** a keyboard user tabs to the heart icon
- **THEN** a tooltip says Donate
