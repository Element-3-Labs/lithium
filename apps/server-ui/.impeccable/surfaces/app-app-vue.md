---
version: 1
slug: "app-app-vue"
primary_target: "app/app.vue"
related_targets: []
---

# Surface brief: server web UI (apps/server-ui)

**Mode:** Operate. **Build path:** code-led.
**Audience:** the owner (non-technical and self-hoster equally), on desktop browser, inside the TV/desktop apps' web view (D-pad, 10-foot), and phone browser.
**Job:** first-run setup (owner account, first library, TMDB key, invite household), then admin: libraries, folders, scans, access, users, metadata settings. Browsing and direct play exist but stay simple.
**Must not feel:** technical (no *arr jargon or form walls; paths and ids live behind Advanced).
**Quality bar:** Plex web app; Plex Apple TV app for browsing and TV mode; Plexamp for artwork-adaptive colour (all user-named). User asks: clean and generously padded.

## Direction contract

THESIS: The server's admin as a calm, dark, artwork-forward media app at Plex's craft level. It refuses the *arr form wall and the grey SaaS dashboard: every library shows its own posters, every status is a plain sentence.

OWN-WORLD: Charcoal ground, raised charcoal panels and a hairline separator; light grey text in two strengths; one amber accent reserved for primary actions, the current nav item and focus. State colours only where they mean something: blue scanning, amber needs attention, red unavailable or error, green done. Poster artwork is the only saturated colour, and it leads: ground and accent adapt to the selected item's artwork palette. System UI font, tabular numerals, 8 px radii, soft panels without heavy shadows. Clean and generously padded: low density, roomy cards, large hit targets.

STORY: A new owner creates their account, picks a folder from a browser instead of typing a path, watches the library fill in live, adds a TMDB key when told why, and invites the household. Later they open the UI to check a library, fix access or add a user, and every screen says what is happening in plain words.

FIRST VIEWPORT: 232 px sidebar (brand, server name, Home, Libraries, Users, Settings; Advanced toggle at the bottom). Main area: setup banner across the top (amber outline) naming the next step with its primary button; "Libraries" heading with "Add library" on the right; two-column grid of library cards, each a poster strip on top, then name, counts, and a coloured status line with a progress bar while scanning. Phone: top bar with menu, one column. TV: same layout at 10-foot scale with a 3 px amber focus ring on every focusable element.

FORM: The category standard (canon), chosen by the user in the safer re-roll (round 3 of the direction hand); not from the ranked list. seed:d71605f5c326eff6. Signature move: artwork-adaptive colour, as in Plexamp: on an item page and around the focused tile (the Plex Apple TV pattern, the focused item's backdrop behind poster rows), the ground, accent and focus ring ease to the artwork palette the server derives from the poster. Signature interaction: live state, as scan and metadata events arrive the cards update in place. Motion grammar: 150–200 ms opacity and transform only, nothing on page load, all off under reduced motion.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- Logo: none yet; text wordmark until one exists.
