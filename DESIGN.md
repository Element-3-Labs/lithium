---
name: Lithium
description: A self-hosted media server whose web UI is a calm, dark, artwork-forward media app in the category standard.
colors:
  charcoal-ground: "#101114"
  charcoal-surface: "#1b1c1f"
  charcoal-raised: "#232427"
  hairline: "#27282b"
  text-strong: "#ececec"
  text-muted: "#a3a7b0"
  marquee-amber: "#e5a00d"
  on-amber: "#1a1300"
  state-info: "#5aa9ff"
  state-warning: "#f0b23e"
  state-danger: "#ff6b5e"
  on-danger: "#1a0503"
  state-success: "#46c37b"
  scrim-black: "#000000"
typography:
  display:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "3rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.025em"
    fontFeature: "\"tnum\" 1"
  headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.025em"
    fontFeature: "\"tnum\" 1"
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.333
    letterSpacing: "-0.025em"
    fontFeature: "\"tnum\" 1"
  title-sm:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.556
    fontFeature: "\"tnum\" 1"
  body-lg:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.625
    fontFeature: "\"tnum\" 1"
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "\"tnum\" 1"
  nav:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "\"tnum\" 1"
  body-sm:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.429
    fontFeature: "\"tnum\" 1"
  label:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.333
    fontFeature: "\"tnum\" 1"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  full: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
  "14": "56px"
components:
  button-primary:
    backgroundColor: "{colors.marquee-amber}"
    textColor: "{colors.on-amber}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "8px 20px"
    height: "40px"
  button-primary-lg:
    backgroundColor: "{colors.marquee-amber}"
    textColor: "{colors.on-amber}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0 28px"
    height: "48px"
  button-primary-sm:
    backgroundColor: "{colors.marquee-amber}"
    textColor: "{colors.on-amber}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.charcoal-raised}"
    textColor: "{colors.text-strong}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "8px 20px"
    height: "40px"
  button-ghost:
    textColor: "{colors.text-strong}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "8px 20px"
    height: "40px"
  button-ghost-hover:
    backgroundColor: "{colors.charcoal-raised}"
  button-icon:
    rounded: "{rounded.md}"
    size: "40px"
  button-danger:
    backgroundColor: "{colors.state-danger}"
    textColor: "{colors.on-danger}"
    rounded: "{rounded.md}"
    height: "40px"
  input:
    textColor: "{colors.text-strong}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "4px 12px"
    height: "44px"
  panel:
    backgroundColor: "{colors.charcoal-surface}"
    textColor: "{colors.text-strong}"
    rounded: "{rounded.xl}"
    padding: "40px"
  library-card:
    backgroundColor: "{colors.charcoal-surface}"
    rounded: "{rounded.xl}"
    padding: "24px"
  poster-tile:
    backgroundColor: "{colors.charcoal-raised}"
    rounded: "{rounded.lg}"
    width: "152px"
  poster-badge:
    backgroundColor: "{colors.scrim-black}"
    textColor: "{colors.text-strong}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "2px 8px"
    height: "24px"
  nav-item:
    textColor: "{colors.text-muted}"
    typography: "{typography.nav}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
  nav-item-active:
    backgroundColor: "{colors.charcoal-raised}"
    textColor: "{colors.text-strong}"
  sidebar:
    backgroundColor: "{colors.charcoal-surface}"
    width: "232px"
    padding: "24px 16px"
  setup-banner:
    backgroundColor: "{colors.charcoal-surface}"
    textColor: "{colors.text-strong}"
    rounded: "{rounded.lg}"
    padding: "20px 24px"
  dialog:
    backgroundColor: "{colors.charcoal-ground}"
    textColor: "{colors.text-strong}"
    rounded: "{rounded.lg}"
    padding: "24px"
    width: "512px"
  player-play-button:
    backgroundColor: "{colors.marquee-amber}"
    textColor: "{colors.on-amber}"
    rounded: "{rounded.full}"
    size: "56px"
  player-control:
    textColor: "{colors.text-strong}"
    rounded: "{rounded.md}"
    size: "40px"
---

# Design System: Lithium

## Overview

**Creative North Star: "The Artwork Leads"**

Lithium's server web UI is the media-server category standard executed at full craft: a calm charcoal room in which the posters are the only saturated thing, and the room itself takes its colour from whatever artwork is in front of you. The quality bar is the Plex web app for admin and browsing, the Plex Apple TV app for 10-foot browsing (the focused item's backdrop behind the poster rows, a large focus lift, minimal chrome) and Plexamp for artwork-adaptive colour. Familiar beats distinctive here by standing product decision: nothing should make a Plex user hesitate.

The chrome is quiet and roomy. Two charcoal steps above the ground carry panels and controls, text comes in exactly two strengths, and one amber accent marks primary actions, the current nav item, done states and focus. State colours appear only where they mean something, and every status is a plain sentence in its state colour, never a code or an icon alone. Density is deliberately low: generous panel padding (24 to 40 px), large hit targets (40 px controls, 48 px primary actions on detail pages), and wide gutters.

The same tokens will drive the future TV and desktop apps (React Native). Colour hexes, radii, spacing, the focus ring, motion durations and the palette algorithm are platform-neutral; the web-specific mechanics (CSS `color-mix`, `rem` scaling, `?tv=1`, the DOM spatial-navigation helper) are marked as such where they appear.

**Key Characteristics:**
- Dark charcoal ground with two tonal steps and a hairline; no light theme.
- Artwork-adaptive ground, accent and focus ring (`--art-*`), derived server-side from each poster.
- One accent (amber by default) for primary action, current place, done and focus.
- Status as a coloured plain sentence: blue working, amber attention, red unavailable, green done.
- System UI font with tabular numerals everywhere.
- One focus style, 3 px solid accent, readable from the couch; TV mode scales everything 150%.
- 150–200 ms opacity and transform only; nothing animates on page load.
- Paths, ids and expert settings show in plain view, below the everyday ones and in muted text; there is no Advanced toggle.

## Colors

A charcoal neutral ramp with one warm amber voice and four state hues, all of which the artwork palette may tint but never replace with green or red.

### Primary
- **Marquee Amber** (`marquee-amber`): the default accent and `--art-accent` fallback. Primary buttons, the active nav icon, the setup banner outline (at 50% opacity), completed setup steps, the resume-progress bar on posters, the player's play button and scrubber, text selection (at 45%) and the focus ring. It reads 8.1:1 on the ground.
- **On Amber** (`on-amber`): near-black text and icons on amber surfaces (8.2:1). The artwork palette replaces it with pure black or white, whichever reads better on the derived accent.

### Neutral
- **Charcoal Ground** (`charcoal-ground`): the page background and `--art-bg` fallback; also the dialog surface. The body eases its background-color over 200 ms when the artwork changes it.
- **Charcoal Surface** (`charcoal-surface`): the sidebar, mobile top bar (at 95% with backdrop blur), panels, library cards, user rows, the setup banner. Defined as `color-mix(in oklab, var(--art-bg) 88%, white 6%)`, so it follows the artwork ground; the hex is its value over the default ground.
- **Charcoal Raised** (`charcoal-raised`): the second step, `color-mix(in oklab, var(--art-bg) 82%, white 10%)`. Active and hovered nav items, secondary buttons, ghost hover, poster placeholders, popovers and menus, the empty part of progress tracks.
- **Hairline** (`hairline`): every border and input stroke, `color-mix(in oklab, var(--art-bg) 80%, white 12%)`; also the scrollbar thumb.
- **Text Strong** (`text-strong`): titles, body and active labels (15.5:1 on the ground).
- **Text Muted** (`text-muted`): secondary lines, captions, counts, inactive nav (7.6:1 on the ground, 6.1:1 on raised).
- **Scrim Black** (`scrim-black`): the player stage, the player's top and bottom gradients (80–85%), and poster overlay pills (70% with a small blur).

### State
- **Info Blue** (`state-info`): working. "Looking through your files…", "Waiting for the first scan…" and the indeterminate scan bar.
- **Attention Amber** (`state-warning`): needs attention, such as items waiting for posters. Deliberately in the accent's family; it is a text colour, never a fill.
- **Danger Red** (`state-danger`): unavailable or error, destructive menu items and confirmations. Fills carry `on-danger` text (7.1:1).
- **Success Green** (`state-success`): done, "Up to date · scanned 2 hours ago".

### The artwork palette
Three CSS variables on `:root` carry the adaptive colour: `--art-bg`, `--art-accent`, `--art-accent-fg`. Everything that should follow the artwork reads them: `--background`, `--surface`, `--surface-raised`, `--border` (via `color-mix`), `--primary` and `--ring`. `useArtworkTheme` writes a palette onto them while a page (an item page) or the playing song (outside TV mode) is mounted and removes them on unmount, so the whole app takes the playing album's colours and a title page opened since shows its own; `useFocusArtwork` does the same for the focused or hovered poster tile on grids, after a 120 ms settle (400 ms when focus leaves) so D-pad sweeps don't flicker.

The palette is derived on the server (`metadata/palette.rs`) from a 48×72 thumbnail and shipped with each item as `{ background, accent, text }`:
- **Background:** the dominant colour's hue at saturation ≤ 0.6 and lightness 0.14, stepped darker until white text reaches WCAG AA (4.5:1).
- **Accent:** the poster's most vivid usable colour (saturation ≥ 0.3); a contrasting hue wins only when it covers at least 15% of vivid pixels. It is lifted to saturation ≥ 0.55 and lightness ≥ 0.5, then lightened until it reaches 3:1 against the background. Without a usable colour it falls back to amber `#e5a00d`.
- **Text:** black or white, whichever contrasts more with the accent.

The algorithm is platform-neutral: the native apps consume the same three values from the API. They must recompute the surface steps themselves (OKLab mix of the ground with white at the ratios above) since `color-mix` is a CSS feature.

### Named Rules
**The Artwork Leads Rule.** Poster artwork is the only saturated colour on a screen. Chrome stays charcoal; adaptive colour reaches the ground, the accent and the focus ring, nothing else.

**The Reserved Hues Rule.** Green and red mean success and danger. A derived accent is never green or red (hue bands 0.22–0.45 and outside 0.025–0.97 are excluded), and no decorative use of either hue is allowed.

**The Plain Sentence Rule.** A status is a sentence in its state colour (`body-sm`, `role="status"`), with a thin bar only while work is in progress. Never a bare code, chip or coloured dot.

## Typography

**Display Font:** system UI (`system-ui, -apple-system, Segoe UI, Roboto, Helvetica Neue, sans-serif`)
**Body Font:** the same stack
**Numerals:** tabular (`font-variant-numeric: tabular-nums`) on the body, so counts, sizes, times and progress never jitter.

**Character:** the platform's own voice, as Plex and the platform media apps use it. Hierarchy comes from size and weight (600 for headings, 500 for emphasis), with slightly tightened tracking on large headings. On React Native the same rule means the platform system font (San Francisco, Roboto) with `fontVariant: ['tabular-nums']`.

### Hierarchy
- **Display** (600, 3rem from `md`, 2.25rem below, line-height 1): the item title on an item page, balanced wrap. One per screen.
- **Headline** (600, 1.875rem, 1.2, tight): page titles (Libraries, Users, a library's name, Welcome to Lithium).
- **Title** (600, 1.5rem, 1.333, tight): section headings such as an item's seasons or episodes; also the sign-in heading.
- **Title Small** (600, 1.125rem to 1.25rem): card names, panel headings, empty-state headings, the player's title bar.
- **Body Large** (400, 1.125rem, relaxed 1.625, max 68ch): item overviews.
- **Body** (400, 1rem, 1.5): default text, poster titles (at 500), setup banner title (at 600).
- **Nav** (400, 0.95rem; 500 when current): sidebar links.
- **Body Small** (400, 0.875rem, 1.429): the workhorse for secondary lines, statuses, captions, buttons and form text.
- **Label** (500 to 600, 0.75rem): overlay counts on posters, path lines, sign-out username.

### Named Rules
**The No Eyebrow Rule.** Headings stand alone. There are no uppercase kickers, tracked labels or decorative overlines; small section headings (the sidebar's "Browse") are sentence case in `body-sm` muted.

## Layout

A sidebar app at desktop widths, a top bar with a menu on tablets (`md` to `lg`, 768 to 1023 px), and a bottom tab bar on phones (below `md`, never in TV mode).

- **Frame:** a 232 px sidebar (`14.5rem`, sticky, full height, `charcoal-surface`, 24 px vertical and 16 px horizontal padding) and a fluid main column. Below `lg` the sidebar becomes a 288 px left sheet behind a sticky top bar with a menu button.
- **Main column:** max 1600 px, centred, horizontal padding 20 / 40 / 56 px (base, `sm`, `lg`), vertical padding 32 px (48 px at `lg`).
- **Spacing rhythm:** a 4 px base. 8 and 12 px inside rows and between controls; 16 and 24 px between related blocks and as card padding; 32 and 40 px for panel padding and between sections; 56 px between the major blocks of an item page.
- **Poster grids:** `repeat(auto-fill, minmax(9.5rem, 1fr))` with 24 px column gaps and 32 to 40 px row gaps, leaving room for the focus lift.
- **Library cards:** one column, two from `md` (768 px), three from `2xl` (1536 px), 24 px gaps.
- **Item page:** poster (12 to 18 rem) beside the title block, bottom-aligned, from `md`; stacked below.
- **TV mode:** the same layout at 10-foot scale. `?tv=1` (remembered for the session; `?tv=0` turns it off) adds `html.tv`, which sets the root font size to 150%, so every rem-based size, gap and radius scales together. Web-specific mechanism; the native apps apply an equivalent 1.5× scale factor.

## Elevation & Depth

Mostly flat with tonal layering: ground, surface and raised are three charcoal steps, and the hairline separates where tone alone is not enough. Shadows are reserved for artwork, which should feel like a physical print lifted off the wall.

### Shadow Vocabulary
- **Poster lift** (`box-shadow: 0 8px 24px -12px rgb(0 0 0 / 0.6)`): poster tiles in grids.
- **Strip poster** (`box-shadow: 0 8px 20px -8px rgb(0 0 0 / 0.6)`): the small posters in a library card's strip.
- **Hero poster** (`box-shadow: 0 24px 48px -16px rgb(0 0 0 / 0.7)`): the large poster on an item page.
- **Dialog** (Tailwind `shadow-lg`): dialogs and alert dialogs over a dimmed overlay.

### Named Rules
**The Prints Cast Shadows Rule.** Only artwork and floating layers (dialogs, menus) cast shadows. Panels, cards and controls are flat tone.

**The Backdrop Rule.** On item pages and poster grids the focused item's backdrop (or its poster) sits fixed behind the content at 30% opacity, top right, 70 vh tall, faded into the ground by two gradients (to the right from 30%, upward from 35%). It is decoration and never carries information.

## Shapes

Softly rounded rectangles throughout, scaled by role from one `--radius` of 8 px: 6 px for small inner parts, 8 px for controls (buttons, inputs, nav items, menus, strip posters), 12 px for poster tiles, the setup banner and dialogs, 16 px for panels, cards and the item hero poster. Fully round is reserved for pills and dots: overlay badges, avatars, progress tracks, setup step markers, the Overview's tabs and the player's play button. Poster shapes follow the media: 2:3 for movies, shows and seasons; 1:1 for music; 16:9 for episodes and videos.

## Components

### Buttons
Calm, solid and large enough for a remote. shadcn-vue base with sizes enlarged for this system.
- **Shape:** gently rounded (8 px); medium weight; 16 px icons with an 8 px gap.
- **Sizes:** `default` 40 px tall with 20 px sides; `sm` 36 px; `lg` 48 px with 28 px sides and 16 px text (page-level actions such as Add library, Play, Add a person); `icon` and `icon-lg` 40 px square; `icon-sm` 32 px; `xs` 24 px only inside dense rows.
- **Primary:** accent fill (follows `--art-accent`) with accent foreground; hover at 90%. At most one primary action per view.
- **Secondary:** raised charcoal fill; the pairing for Edit, From the start, Mark watched.
- **Ghost:** no fill, raised fill on hover; icon buttons (menus, close, player controls) and soft destructive actions coloured `state-danger` text.
- **Danger:** a `state-danger` fill with `on-danger` text, used only for the final confirmation in an alert dialog.
- **Disabled:** 50% opacity, no pointer events.
- **On phones:** a page shows 3 main buttons at most, filling the width of each line; the rest is in the "⋯", at the right of the last button's line (`ActionRow`). In lists, marks such as Offline are icons, so every row keeps room for its title.

### Poster tiles (signature)
The browsing unit, shared by Home, library and item pages.
- **Structure:** artwork at the media's aspect ratio in a 12 px rounded frame on raised charcoal with the poster-lift shadow; below it a 12 px gap, the title in medium weight and a muted caption (year, or seasons or items count), both truncated.
- **Placeholder:** no artwork shows the kind icon at 60% opacity and the title, centred in muted text.
- **Overlays:** top right, a 24 px round black-70% pill with a check for watched, or a count pill for unwatched episodes; bottom edge, a 4 px resume bar in the accent on a black-50% track.
- **Focus and hover:** the artwork frame (not the caption) lifts: scale 1.03 on hover, 1.05 on keyboard focus, over 200 ms, and on focus the 3 px accent ring sits 3 px outside the frame. Focus or hover also features the item, tinting the page and showing its backdrop.

### Library cards
- **Corner Style:** 16 px; flat `charcoal-surface`.
- **Poster strip:** a 176 px tall raised band of up to several sample posters (8 px rounded, 8 px apart, 12 px inset), fading out to the right; "Nothing found yet" with the kind icon when empty.
- **Body:** 24 px padding with a 16 px stack: kind icon and name in `title-sm`, a muted "N movies · size" line, the folder line, a ghost options menu, then the status sentence. A card whose folders can't be reached drops to 80% opacity with a greyscale strip.

### Panels and rows
Flat `charcoal-surface`, 16 px corners. Empty states, sign-in, setup and the details panel use 32 to 40 px padding; list rows (users) use 20 px by 24 px with a 44 px round initial avatar; season and album track rows use 80% surface, 8 px corners, 16 by 20 px padding and raise on hover.

### Inputs / Fields
- **Style:** transparent fill with a hairline stroke, 8 px corners, 12 px sides; muted placeholder. Forms set inputs to 44 px tall, slightly taller than the 40 px buttons beside them.
- **Focus:** the accent ring (see Focus and TV). **Error:** danger stroke.
- **Folders:** chosen with the folder picker, a browsable list, never a typed path by default.

### Badges
The only pills in the build are the poster overlays above, plus the tabs of a server's Overview (full round, 12 by 6 px, raised fill when current). The shadcn Badge component is installed but unused; a future badge follows the overlay pill: full round, `label` type, quiet fill.

### Dialogs
Centred, max 512 px (wider where a form needs it), ground-coloured with a hairline border, 12 px corners, 24 px padding (32 px for confirmations), shadow over a dim overlay. Open and close fade and scale from 95% over 200 ms. Confirmations name the consequence in plain words and offer a gentle cancel ("Keep them") beside the danger action.

### Navigation
- **Sidebar:** the "Lithium" wordmark (`title-sm` at 1.25rem, tight) and a muted server name; nav items 12 px by 10 px with 20 px icons and a 12 px gap, muted at rest, raised fill and strong text on hover; the current item keeps the raised fill, medium weight and an accent icon. A "Browse" group lists libraries with item counts. The Advanced settings switch and Sign out sit at the bottom.
- **Settings and server pages:** one list beside the page, 184 px wide, sticky: rows of 12 by 8 px (8 px corners), muted at rest, raised fill, medium weight and strong text for the page shown. A group is a row like the others with a chevron, its pages indented 16 px under it; closed at first but for the page shown's, and marked as that page when closed. Up and Down walk it, Right enters the page, Left comes back to the page's row. Phones show the list as a page of its own.
- **Tablet:** sticky top bar (surface at 95%, blur) with a menu button opening the same nav in a left sheet.
- **Phone:** a bottom tab bar (surface at 95%, blur, 60 px plus the home indicator's inset): Home, Search, Music, Video and You, each a 24 px icon over a label; the current tab has strong text and an accent icon (You shows the avatar, ringed in the accent). A page outside the tabs stays under the tab it was opened from; tab pages show no Back. Player bars dock above it (`--dock`). Music, Video and You are lists of 56 px rows (a 40 px icon tile, a name and a muted line, a chevron).

### Setup banner
Across the top of Home while setup is incomplete (admins only, dismissible): `charcoal-surface`, 12 px corners, a 1 px accent outline at 50%, 20 by 24 px padding. "Setup · 2 of 4", then the steps as 20 px round markers (filled accent with a check when done, muted outline when not; the next step in medium weight), then one primary button naming the next step and a ghost close.

### Media player
Full-screen black stage. A top bar (title, close) on a black-80% gradient and a bottom control bar on a black-85% gradient with 32 px sides and 32 px bottom padding: a tabular time, the accent-tinted scrubber, a tabular duration; then 40 px ghost controls (back 10 s, forward 10 s, mute, full screen) around a 56 px round accent play button, which takes focus on open. Controls fade out after 3 s of playback without input (200 ms opacity) and return on any pointer or key; Space toggles, Escape closes. When the browser can't play a file the stage says why in two plain sentences.

**Music.** A bar docked along the bottom (above the tab bar on phones): the cover, title and names, previous / 44 px round accent play / next, the timeline, the queue's buttons, the volume and close. On phones it keeps only the cover, names, play and next, with a 2 px accent progress line along its top; swipes skip. Its cover and title open the **full player**: a dialog over the whole screen on the album ground, with the cover blurred behind at 35%; a chevron (close) and a stop button on top; then the cover (12 px radius, large shadow) as large as fits, the title in Title Large with artist and album as links, the timeline with tabular times, 48 px previous and next around a 64 px round accent play button (focus lands on it), then a ghost row: shuffle, repeat, queue, "Play on", the sleep timer (its label shows what's left, accent while set), the lyrics (when the song has some) and the song's details; lyrics and details open as a surface panel under the row, one at a time. Synced lyrics are 18 px lines in muted text, the one being sung in full foreground and kept centred in the panel; tapping a line plays from it. While the lyrics are open they take the cover's place and its exact square, scrolling inside it; anything else said there ("Looking for lyrics…", "No lyrics found for this song.") is centred in that square, so nothing around it moves. From `md`, and on a phone held sideways (landscape, at most 32rem tall), the cover sits left and the controls right, with the volume at the end of the row (from `md`), clear of the safe areas. Drags follow the finger, each with a button too: down from the top row, cover or title moves the sheet and closes it past a quarter of the screen or on a flick (else it springs back); sideways on the cover slides the next or previous cover in and skips past a quarter or on a flick (else it snaps back; it resists where there's no song); up opens the queue. Settling slides take 300 ms on the sheet curve, none under reduced motion. It slides up on open (200 ms), not again for the next song. From one song to the next, when the cover differs, the covers slide 20 px with a fade the way the queue goes (300 ms: Next, out to the left and in from the right; Previous, the opposite) while the blurred cover behind does the same by 100 px, always reaching past the screen's edges, and the album's colours ease (500 ms).

### Focus and TV
- **Focus ring:** one style everywhere, `outline: 3px solid var(--ring)` with a 3 px offset and the small radius. The ring follows the artwork accent. Poster tiles draw it on the artwork frame.
- **Spatial navigation:** arrow keys move focus to the nearest focusable element in that direction (along-axis distance plus three times the sideways offset), scoped to an open dialog, leaving arrows to text fields, sliders, menus, listboxes, tab lists and media; the target scrolls into view. Escape goes back when no dialog is open. The rule is platform-neutral; the DOM helper is web-only (native apps use the platform focus engine).
- **Scale:** TV mode at 150% (see Layout); body text reaches about 24 px at 1080p.

### Motion
150–200 ms on opacity and transform (plus colour on hover states), default easing. Uses: poster lift (200 ms), player chrome fade (200 ms), dialog fade and scale (200 ms), the body background easing to a new artwork ground (200 ms), and the full player's change of song (300 ms covers and the seekbar's way to the new song, 500 ms background and colours), the one longer motion. Nothing animates on page load. Continuous motion is limited to six places: the indeterminate scan bar (1.4 s slide) while a scan runs, and the full player's caged logo, audio spectrum, night drive, waves and vinyl (below), only while the music plays (the night drive's car and the waves then take a few seconds to come to rest, the record one). Under `prefers-reduced-motion: reduce` every transition and animation is switched off.

### Music without a cover
In the full player only (tiles and the bar keep the drawn cover), and for every song when "Caged logo" is chosen in the pill at the cover's bottom left: the Lithium mark, or the server's own logo, is held in the cover's square as in a cage: it drifts about the middle, slowly and on no path one could learn, never farther than 30% of the way to a wall. The square has no ground and no border: the smoke shows through, and the hits alone tell where its walls are. When it hits one (only with "React to the music"), a wide, diffuse light, without a bright middle, swells a little from that exact point in the background, goes on the way the logo was going and fades (about 1 to 1.3 s, 16% at its brightest, no hard edge: a decoration, never what one looks at). Nothing flashes in the square itself. Behind, smoke in the logo's colours replaces the blurred cover: for Lithium's, slate over near-black with amber on less than a tenth of it, two still stencils (`scripts/smoke.mjs`) drifting over each other in 47 s and 31 s. The player's ground and accent are the logo's too: the default amber for Lithium's, those the server took from its picture for a server's own (any hue, green and red included; neutral for a black, white or grey one). Each animation has its own options at the cover's bottom right: "React to the music" makes the covers pulse with the bass, and throws the logo at a wall on every bass drum, quick ones too, and on the snares that aren't in a quick run. In the 0.3 s before the drum it gathers speed, hits exactly on it, is blurred along its way when quick (as a film's 24 ms exposure, 40 px at most; not on a TV), and is back to its drift 0.6 s later; drums closer than that send it from wall to wall. The wall and the place on it are random, never the same wall twice in a row. The light leaves the wall at the logo's own speed on screen and slows down as it fades (never farther than 80% of its size); the harder the drum hits against the song's others of its kind, the brighter and the longer; a snare's light is larger and brighter (1.7 times the usual size, 1.35 times as bright), a bass drum's smaller and softer (0.8 and 0.75 times). All of it is as strong as the song is there: whole in its main part, down to 30% in its quietest ones (how loud the 2 s from the drum on are, against the song itself). Three full lights a second at most, for the snares first, then the hardest hits, for people sensitive to flashes: the drums between have a soft one (5% at most, over in half the time). Lights add up (`plus-lighter`): they glow over the smoke and where they cross. Off, or in a break without drums, it only drifts, and nothing lights up. The drums are read from the song on the device, never on the server (the next song's ahead, in the web player). Everything stops with the song; under reduced motion the logo rests in the middle.

### The queue as a cover
In the full player, when "Queue" is chosen in the pill at the cover's bottom left: a list in the cover's square, on the lyrics' ground (surface at 70%, blurred). Rows are 64 px (48 px cover), the playing one 96 px (80 px cover, 18 px semibold title, on the raised surface); its title stays in the foreground colour, as the accent is too faint there on some albums. Played songs are at 60%. One played song stays above the playing one; the list scrolls smoothly to each new song, never while someone browses it, and at once under reduced motion. The pill has its own strip under the list and always shows, so it never covers a song. No option of its own. The blurred cover and the album's colours stay behind it.

### Audio spectrum
In the full player, for "Audio spectrum" in the pill at the cover's bottom left: no picture, only the seekbar's 4 px line. The bar sits in the very middle of the screen's height (names above it, times and controls under it; it never moves for what opens below) and goes on to the left edge, where it bends upwards with the music, up to 28% of the screen (220 px at most), bass at the edge, flat again where it meets the bar. On an upright phone the names, the bar and the controls are at the bottom, under the thumb: the bar leaves the screen on the left, and the line comes back in above, a little under halfway between the screen's top and the names, and crosses it. All of it is the accent, which is the song's here, also on a TV and for another device's song, where the other covers keep the page's. The song's blurred cover stays behind. "Glow" makes it a current: a 3 px line with a white-hot middle and two thin strands around it, pushed at most 11 px off their way, in a halo of sixteen ever wider, fainter strokes (64 px, no blur filter: WebKit and TVs redraw one too slowly; eight, twice as strong, on the Apple TV). The current fades out over the last 24 px before the handle, which stays steady. The halo keeps its brightness: nothing flashes. Without a sound to hear, a low, slow wave.

### The cover's options
The choice of animation and its own switch, pills in the cover's bottom corners, show on hover or focus with a pointer. On a touch screen they stay hidden, and take no tap, until the player is tapped anywhere; they go 4 s after the last tap (not while their menu is open). Always there on a TV. "Glow" is on at first, "React to the music" too for the caged logo, not for the covers.

### The scene alone
Over "Night drive" and "Waves", a button at the screen's bottom right (40 px, an eye) fades everything else out in 300 ms: cover, names, seekbar, controls, top row. In "Night drive" it's one of its slanted buttons, in "Waves" white on the pills' dark ground. "Waves" loses its shade behind the words with them. Nothing moves, so that it all comes back in place. The button itself goes after 4 s without the mouse, a tap or a key, and any of them brings it back, also on a TV.

### Night drive
In the full player, for "Night drive" in the pill at the cover's bottom left: behind the whole player, in place of the blurred cover, a car seen from behind on a road of three lanes, at night. The road goes away in the middle of the cover's square, which stays empty; everything else is where it is with the covers, with no shade over the road and no shadow on the words. They're read by a thick solid edge instead: words, times, seekbar, volume and buttons are white, edged in the road's own colour, darkened to a lightness of 0.5 at most so that white always reads on it (`--edge`); what's on, and Play, the other way round; the focus ring is white. Buttons are rounded squares (0.5rem), each leaning its own way (skewed on both axes, turned a little in depth), as cut out by hand; all together turned 10° up to the right (4° on a phone), except the song's details, which are read at length; the title goes away towards the road, and the seekbar rises 1.2° with it, in a plane only, so that its handle stays under the finger. The title is 1.6 times larger, in a brush script (Kaushan Script; the system's font for other alphabets), turned 3° up, on two even lines when it has several words and each half fits (20 letters at most), the first one above where a single line would be. The lyrics have no panel there: white lines with the same edge straight on the scene, turned 14° in depth and 4° up, each leaning its own way, at 70% but the one being sung, which is larger, in the title's brush; they fade out at both ends. The road is asphalt first: stones, cracks, worn paint; about a quarter of it lies under puddles, which mirror the scene. Two thin lines of light edge it, white-hot with a wide soft halo, with gates, street lamps, every 2.4 km on the left a small black screen with Lithium's mark and name in the accent, in TV noise (something to find), a city on the left (16 light towers with windows and neon signs, over again; their windows never change), palms and a striped sun over the sea on the right, all in two hues: the album's accent and its background's, or a neighbour of the accent; shades of orange (`driveColors`) without any. The car is dark grey, its tail lights always an intense red with a halo, white-hot in their middle, brighter as it brakes. Fog swallows what's far, and its lights come through first; nearer, it shows their light in the air: cones under the lamps, low banks along the lines and before the car. The picture is sharp around the car and softly blurred above and below, as through a tilt-shift lens; the car itself is never blurred. The car is halfway between two lanes exactly on a drum; it answers the hardest drums, 0.6 s apart at least, and drives at the song's pace: quick nearly all the time, 50 km/h in the calmest parts and up to 270 in the most nervous. At speed it drifts: its tail slides out as it changes lane, a little for one lane and twice as much when it sweeps over two at once (now and then, only when quick), and swings back past the middle. Where the song is strong, every 8 s at most, a ramp with arrows of light stands in its lane instead of a block: the car leaves it, hangs in the air while all lights go low (a second at most from the ramp's foot to the road), the camera and the sharp band going up with it, then drops in 0.15 s and strikes the road exactly on one of the hardest bass drums: everything flares, the camera jolts, its springs give, with orange sparks from under it for about a second and their light on the asphalt: the only colour, with the tail lights, which isn't the album's. Other things come seldom, each on its drum: arrows on the road which speed the car up to where the song sets off, never where it's calm (flames from the exhausts, and orange sparkles shot out backwards every way, everything drawn out); two doors which slam nearly shut on two hard drums, the car between them; and slower cars to overtake instead of some of the blocks, about two in three painted in one of the album's two colours, the others dark. Every light (neon, lamps, signs, their light in the fog and on the road) is dim and in its own colour by itself, and flares on those drums, softly on the others; at its fullest, nearly white, only as the car strikes the road; windows and tail lights stay as they are: fewer than two full lights a second. The road turns in slow waves, and the camera goes only 62% of the way the car goes across. Nothing starts again: for the next song the car brakes, the colours turn into the new ones in 2 s, the scene's and every word's and control's together, and it takes that song's pace; paused, it rolls to a stop. A block fades once the car has passed it, before it would flash over the camera. It draws 60 frames a second at most, on screens which could show more too, and 1.3 million points at most, whatever the screen's size (what's around the car is drawn apart, finer); fewer where most frames come late. TVs draw 30 frames a second, without mirror, blur or lens: their glow is soft pictures added up. Still under reduced motion.

### Waves
In the full player, for "Waves" in the pill at the cover's bottom left: the cover, names and controls as with "Covers", and a sea of dots in place of the blurred cover, seen from a plane. Always nearly black: the album's own hue in front, its complementary one at the horizon and in a faint glow over it (shades of Lithium's orange, then blue, without colour). Sharp a little ahead, blurred right under and towards the horizon. The bass drum raises a ridge which rolls away; the snare sends a wave of bigger dots in the same colours; voices raise the swell and the treble ripples it. The plane goes slowly over calm music and fast over quick music, leans into its turns, 10° at most. Behind the words the finished picture is at 36%, so that white reads at 4.5:1 or more, however many dots pile up. The picture's brightness as a whole hardly changes: nothing flashes. Colours turn into the next song's in 2 s.

### Vinyl
In the full player, for "Vinyl" in the pill at the cover's bottom left: the names and controls as with "Covers", on a black record larger than the screen. Its label is the cover, round, as wide as the cover's square (the logo on its smoke's colour without a cover), with a small hole in its middle (5.6% of it) and the turntable's pin through it: turned steel with a brushed top and a bevel, ray traced under a photographed studio's light, still while the label turns around it. The record follows a photo of a real one: a thin smooth black ring around the label (to 1.04 times its radius, much less than a real one: the owner found it too empty), then the grooves, with a thin dark line between two tracks, never evenly spaced. The lamp's light doesn't move, as on a real record: two wide fans and two faint ones, whose edges break into fine streaks, at 40% and nearly white, with only a hint of the album's hue (Lithium's orange without any). What turns with the label is the wear of the grooves and a little dust, seen where the light falls. White reads at 7:1 or more anywhere. A turn takes 6 s (a real one takes 1.8 s, too fast to see the cover); the record takes 1 s to reach its speed, and as long to stop. The pictures are made by `scripts/vinyl.mjs`. No option of its own. Under reduced motion nothing turns.

### Nothing hidden
There is no Advanced toggle: file paths, folder lists, file names, provider ids, manual matching and expert settings always show. Expert settings sit below the everyday ones, worded plainly, each with a working default.

## Do's and Don'ts

### Do:
- **Do** read colour through the adaptive variables (`--background`, `--surface`, `--primary`, `--ring`) so new surfaces follow the artwork.
- **Do** keep the accent to primary actions, the current place, done markers, progress and focus.
- **Do** write every status as a plain sentence in its state colour: blue working, amber attention, red unavailable, green done.
- **Do** give every focusable element the 3 px accent ring with a 3 px offset, and make every screen operable with arrow keys and Enter alone.
- **Do** use 40 px controls and 48 px page-level primary actions; pad panels 24 to 40 px.
- **Do** keep motion to 150–200 ms opacity and transform, nothing on load, and none under reduced motion.
- **Do** use tabular numerals for counts, sizes, durations and times.
- **Do** show paths, ids and expert settings, after the everyday ones and in muted text.

### Don't:
- **Don't** use green or red as an accent or decoration; they are reserved for success and danger. One exception: the player around a server's own logo.
- **Don't** add saturated colour to chrome; the artwork is the colour.
- **Don't** hide an option behind a switch or toggle; and don't use *arr terms.
- **Don't** put shadows on panels, cards or controls; only artwork and floating layers cast them.
- **Don't** add eyebrows, uppercase kickers or decorative overlines above headings.
- **Don't** introduce a light theme or a web font; the system UI font is the brand voice.
