# web-ui Specification

## Purpose
The server web UI lets the owner set up a Lithium server and run it from a browser, a phone, or the TV apps' web view: first-run setup, sign-in, libraries, users, settings, and simple browsing and playback.

## Requirements

### Requirement: Served by the server
The web UI SHALL be a static single-page build that `lithium-server` serves from its web UI directory, and SHALL talk only to the same server's `/api/v1` API and event stream.

#### Scenario: Open the server in a browser
- **WHEN** a user opens `http://<server>:8730/` with the web UI build configured
- **THEN** the web UI loads without any other web server

### Requirement: First-run setup
When the server reports that setup is needed, every route SHALL lead to a setup wizard with these steps: create the owner account; add a first library by choosing its kind, a name and a folder from a folder browser; optionally enter a TMDB API key, with one sentence explaining what it is for and a link to get one; finish. The owner SHALL be signed in after the first step. Each step SHALL validate input and show the server's error messages next to the field they concern.

#### Scenario: Blank server to first library
- **WHEN** a new owner completes the wizard, choosing `/media/movies` in the folder browser
- **THEN** they land on Libraries, signed in, with the Movies library scanning

#### Scenario: Skip the TMDB key
- **WHEN** the owner skips the TMDB step
- **THEN** setup finishes, and the setup checklist keeps offering the TMDB key

### Requirement: Sign-in and session
Without a session, the web UI SHALL show a sign-in page; after signing in it SHALL return to the page the user wanted. Sign-out SHALL end the session. When any request returns `401` the web UI SHALL return to the sign-in page.

#### Scenario: Session revoked elsewhere
- **WHEN** a user's device session is revoked from another device and they click anything
- **THEN** they are taken to the sign-in page

### Requirement: Navigation shell and setup checklist
Every signed-in page SHALL share one navigation (Home, Libraries, Users and Settings for admins; Home and Settings for users) that collapses into a menu on narrow screens. Until setup is complete (owner, at least one library, a TMDB key, more than one account), admins SHALL see a checklist naming the next step with a button that does it; hiding the checklist SHALL be remembered with the account.

#### Scenario: Next step is the TMDB key
- **WHEN** an admin has a library but no TMDB key
- **THEN** the checklist names "Add a TMDB key" as the next step with a button that opens that setting

### Requirement: Libraries management
Admins SHALL see each library as a card with sample artwork, its item count, and a plain-language status: scanning with progress, items waiting for metadata, folder unavailable, or up to date. They SHALL be able to add a library (kind, name, folders via the folder browser), edit its name and folders, start a rescan, manage which users can see it, and delete it after confirming that files on disk are not touched. Card statuses SHALL update live from server events without reloading.

#### Scenario: Live scan
- **WHEN** a scan runs while the Libraries page is open
- **THEN** the card shows scanning, then the updated counts when the scan finishes, without a reload

#### Scenario: Delete confirmation
- **WHEN** an admin deletes a library
- **THEN** a confirmation says files on disk are not touched before anything is deleted

### Requirement: Browse and play
Users SHALL browse a library they can see as a grid of posters with search, open an item to see its artwork, overview, year, children (seasons, episodes, albums, tracks) and watched state, and play any file in the browser: the player SHALL send the browser's capabilities, play the server's decision (direct, or HLS for direct stream and transcode), resume from the saved position and report progress while playing. The player SHALL offer audio track, subtitle and quality choices, and SHALL show the server's message when playback cannot start.

#### Scenario: Resume in the browser
- **WHEN** a user starts a movie they stopped at 20 minutes
- **THEN** playback starts at 20 minutes, and the position keeps being saved while it plays

#### Scenario: Sound for every file
- **WHEN** a user plays an MKV whose audio is Dolby Digital in Chrome
- **THEN** the movie plays with sound

### Requirement: Users and settings
Admins SHALL list, create, edit (display name, role, password reset) and delete accounts, with the same rules the API enforces. Every user SHALL be able to change their display name and password and see and sign out their devices. Admins SHALL set the TMDB key (never displayed after saving) and the metadata language.

#### Scenario: Add a household member
- **WHEN** the owner creates the account "kid" and grants it the Movies library
- **THEN** "kid" can sign in and sees only Movies

### Requirement: Simple by default
Server paths, ids, provider ids and expert fields SHALL be hidden unless the user's **Advanced** preference is on; the preference is stored with the account, so it follows the user to every device. Copy SHALL use plain words ("folder", "posters", "can see") instead of technical terms.

#### Scenario: Advanced off
- **WHEN** Advanced is off
- **THEN** library cards and item pages show no server paths or ids

### Requirement: Usable on a TV
Every interactive element SHALL be reachable and operable with arrow keys, Enter and Escape alone, with a clearly visible focus indicator. With `?tv=1` (remembered for the session) the UI SHALL scale for viewing from about 3 metres. The layout SHALL work from a 360-pixel-wide phone to a 1920-pixel TV.

#### Scenario: D-pad navigation
- **WHEN** a user on a TV presses the right arrow on a focused library card
- **THEN** focus moves to the card to its right and stays visible

### Requirement: Adapts to artwork
On an item page, and around the focused item in browse grids and TV mode, the web UI SHALL tint its background, accent colour and focus indicator from that item's artwork palette, transitioning smoothly (no transition with reduced motion). Text SHALL keep at least WCAG AA contrast against the tinted background. Items without a palette SHALL use the default theme.

#### Scenario: Movie page takes the poster's colours
- **WHEN** a user opens a movie whose poster is mostly deep blue with an orange title
- **THEN** the page background turns deep blue and buttons and focus take the orange accent

#### Scenario: No artwork
- **WHEN** an item has no poster
- **THEN** the page uses the default charcoal and amber theme

### Requirement: Smooth page transitions
Page changes SHALL cross-fade.

Opening a movie, show, season or episode from its poster SHALL move that poster into the detail page's poster. Going back SHALL move it into its tile when the tile is on the page.

The detail page SHALL appear with its content when the data arrives within about 400 ms, and with a skeleton otherwise.

With `prefers-reduced-motion` set, pages SHALL change without animation. Browsers without view transitions SHALL change pages without animation.

#### Scenario: Open a movie
- **WHEN** a user selects a movie poster in a library
- **THEN** the poster grows into the detail page's poster, while the rest of the page fades in with its content

#### Scenario: Reduced motion
- **WHEN** the user's system asks for reduced motion
- **THEN** the detail page appears without animation
