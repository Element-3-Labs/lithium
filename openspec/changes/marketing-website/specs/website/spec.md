# Spec Delta

## Purpose
The public Lithium website: it explains what Lithium does, shows the app with real screenshots, points to downloads and donations, and carries the legal pages, in the same design language as the app.

## ADDED Requirements

### Requirement: Landing page
The home page SHALL say what Lithium is, that it is free and open source (AGPL-3.0-or-later) with no account and no paid tier, and which tools it replaces (a media server such as Plex or Jellyfin, Sonarr, Radarr, Lidarr, an indexer proxy and a torrent client). It SHALL link to every feature page, the download page and the donate page, and list the platforms the app targets.

#### Scenario: A visitor reads the hero
- **WHEN** a visitor opens `/`
- **THEN** the first screen states that Lithium is free and open source and shows a screenshot of the app with a link to download and to donate

#### Scenario: A visitor explores a feature
- **WHEN** a visitor activates a feature tile on `/`
- **THEN** the matching `/features/<name>` page opens

### Requirement: Feedback by email
Every page SHALL offer "Request a feature" and "Declare an issue", each opening a dialog usable from the keyboard (Escape closes it, focus returns to the button). A feature request SHALL take a title and a description; an issue SHALL take what happened, optional steps, where it happened (from a fixed list) and an optional version; both SHALL take an optional email. Input SHALL be checked on the server (required fields, lengths, control characters removed, email format) and protected by Cloudflare Turnstile, unseen unless Cloudflare needs the visitor to tick a box. Each accepted message SHALL be emailed to devops@lithium.stream; the site SHALL keep no copy. If sending fails, the visitor SHALL be told it wasn't sent and asked to try again. No IP address SHALL be recorded, and no header of the email SHALL contain a line break from visitor input.

#### Scenario: Send an issue
- **WHEN** a visitor reports an issue on "LG TV" and passes the robot check
- **THEN** an email with the subject "[Issue] LG TV: …" reaches the team

#### Scenario: Missing platform
- **WHEN** an issue is sent without choosing where it happened
- **THEN** the dialog says to choose where it happened and nothing is sent

### Requirement: Every feature
`/features/` SHALL list every feature the app offers today, grouped, each with a one-line benefit and a link to the page that shows it when there is one. A filter box SHALL narrow the list as the visitor types and say how many features match. Features that are not built yet SHALL NOT be listed.

#### Scenario: Filter the list
- **WHEN** a visitor types "voice" in the filter
- **THEN** only the voice features stay visible and the page says how many match

### Requirement: Pages by media type
The site SHALL have a page for Movies (`/movies/`), TV Shows (`/shows/`) and Music (`/music/`), reachable from a "Media" entry in the header and from the landing page. Each page SHALL present what Lithium does for that kind of media, and every feature it shows SHALL be illustrated by a screenshot of the app or a diagram. Diagrams SHALL carry a text alternative describing what they show. A page SHALL only present features that exist in the app.

#### Scenario: Music page
- **WHEN** a visitor opens `/music/`
- **THEN** it shows the equalizer with presets by genre, illustrated by a screenshot or a diagram

#### Scenario: Media menu with the keyboard
- **WHEN** a keyboard user opens the header's Media menu and presses Escape
- **THEN** the menu closes and focus returns to the Media button

### Requirement: Feature and compare pages
The site SHALL have one page per feature area — library, streaming, automation, sharing, apps — each illustrated with app screenshots, and a `/compare` page that lists capabilities against the tools a self-hoster runs today. Comparisons SHALL be by capability only and SHALL use other products' names without their logos.

#### Scenario: Compare by capability
- **WHEN** a visitor opens `/compare`
- **THEN** each row names a capability, the tool usually used for it, and whether Lithium covers it, with no speed or quality claims

### Requirement: Honest, content-neutral wording
No page SHALL contain invented testimonials, user counts, benchmarks, press mentions or unmeasured performance claims. No page SHALL name a tracker, indexer or debrid service, or suggest obtaining content the visitor has no right to; acquisition features SHALL be described as tools the user configures.

#### Scenario: Automation page
- **WHEN** a visitor reads `/features/automation`
- **THEN** sources are described as user-installed addons and no tracker or indexer is named

### Requirement: Download page with placeholders
`/download` SHALL list each platform (macOS, Windows, Linux, Android TV / Google TV, Fire TV, Apple TV, Samsung Tizen, LG webOS, Xbox) and the server. Until a store link exists, a platform's button SHALL be marked "Coming soon" and SHALL NOT lead to a broken or third-party page.

#### Scenario: A store link is not ready
- **WHEN** a visitor views the Apple TV card before its link exists
- **THEN** the card shows "Coming soon" and its button is not a working download link

### Requirement: Legal pages
The site SHALL have `/privacy`, `/terms`, `/cookies`, `/legal` (imprint) and `/credits`, linked from every page's footer. The privacy page SHALL say what donation data is stored, what is public on the donor board, that payments are processed by Stripe, and how to ask for removal. The credits page SHALL list every work shown in screenshots with its author and license.

#### Scenario: Footer links
- **WHEN** a visitor is on any page
- **THEN** the footer links to privacy, terms, cookies, legal and credits

### Requirement: Cookie banner
On a first visit the site SHALL show a cookie banner with equally prominent "Accept" and "Decline" actions and a link to `/cookies`. The choice SHALL be remembered on that browser and the banner SHALL not return until the visitor reopens it from the footer. No optional (non-essential) script SHALL load unless the visitor accepted. The banner SHALL not block reading or keyboard use of the page.

#### Scenario: Decline
- **WHEN** a visitor declines and reloads the page
- **THEN** the banner stays hidden and no optional script loads

#### Scenario: Change the choice
- **WHEN** a visitor activates "Cookie settings" in the footer
- **THEN** the banner opens again with focus on it

### Requirement: Accessible on every input
Every page SHALL be usable with a keyboard or D-pad alone with a visible focus indicator, SHALL have a skip link to the main content, SHALL meet WCAG 2.2 AA contrast, SHALL honor `prefers-reduced-motion`, and SHALL render without horizontal scrolling from 320px wide.

#### Scenario: Keyboard only
- **WHEN** a visitor tabs through the home page
- **THEN** every link and button receives a visible focus ring in order

#### Scenario: Phone width
- **WHEN** the page is 375px wide
- **THEN** no content overflows horizontally

### Requirement: Screenshots use open-licensed media
Every screenshot on the site SHALL be a capture of the real app, and every title, poster, backdrop, album and track visible in it SHALL be public domain or under a license that allows this use, credited on `/credits`. The repository SHALL contain the scripts that seed the demo server and capture the screenshots, so they can be regenerated when the UI changes.

#### Scenario: Regenerate screenshots
- **WHEN** a maintainer runs the seed and capture scripts against a demo server
- **THEN** the site's screenshot files are replaced with fresh captures showing only the credited works
