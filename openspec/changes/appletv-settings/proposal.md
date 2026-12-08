## Why

Phase 7, the last, of making the Apple TV app match the web UI's TV mode 1-for-1. The app's settings were placeholders ("Your account" with Sign out, and Appearance with only Navigation sound), Who's watching? was a bare list of initials, and Request a feature / Declare an issue opened a placeholder page. Main also replaced households with profiles of an account (account-profiles), which this phase follows.

## What Changes

- Shared code moves into `@lithium/core`, the web re-exporting it with no behaviour change and its tests moving with it: the settings section list (`settingsSections`), the notifications' words and groups, the rating sources (`RATING_SOURCES`, `parseRatingSource`) and the feedback sender (`sendFeedback`, `FEEDBACK_URL`).
- Main's merge: Discover reads TMDB through the server's key when the app has none; core's providers take that path through `configureProviders`, given by the web (its signed-in servers) and the Apple TV app (its server).
- Apple TV, as the web's TV mode, in its words:
  - **Who's watching?**: the family as `UserAvatar xl` with their names, focus on the first; a profile with a PIN opens the keypad (avatar, "Enter …'s PIN", the dots, 1–9, Delete, 0, OK) with focus on "1"; "Choose someone else"; "Back to …". Opening a profile replaces this TV's session (`POST /me/profiles/{uid}/session`, with the device's name).
  - **Settings**: the web's frame (title, "Advanced settings", the section pills in the web's order, the page's title and description) and its cards (icon, name, where it applies, status; they open across both columns).
    - Account: Profile (photo, Name, Email), Privacy (Show what I watch to others; Keep finished titles in Later with Advanced), Sign-in for an account holder (PIN, password), Sign out.
    - Profiles: the holder's family with Edit, Add a profile, the editor (Name, PIN, Age limit, Can ask for titles, Libraries, Remove with the holder's password); others read who manages them.
    - Languages: Your languages (Language you speak, Language of descriptions, Audio, Subtitles, Subtitle language).
    - Playback: Crossfade between songs and Equalizer, both shown as unavailable on tvOS with their reason.
    - Notifications: What you get (the switch for all, then "For you").
    - Appearance: Look and feel (Navigation sound), Ratings (Rating icons, Sort by rating uses), Sidebar (move up, move down, show, Back to the usual order), which the sidebar follows at once.
    - Devices: Signed in (This device's name, the list, Sign out, Sign out all other devices), Casting to this screen (Allow casting to this screen, Screen name).
    - Music apps: the Subsonic sign-in details, Make a password, Turn off.
    - Servers: the server this TV knows, its state, Sign out of this server, Remove from this device (with the web's confirmation).
    - No server administration and no admin-only entries ("For admins" notifications stay out).
  - **Request a feature / Declare an issue**: the web's dialog, same fields and words, sent to lithium.stream's app-feedback endpoint; an issue's platform is "Apple TV" and its version the app's, with "Include diagnostics" and "See what's sent".
- e2e: `appletv.mjs` opens Settings, flips Navigation sound and back, opens Profiles (focus on the first profile) and the PIN keypad (focus on "1") when the fixture has a PIN profile, and opens and cancels the feedback form; `appletv-parity.mjs` adds settings, appearance, profiles and feedback.

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV app has the web TV mode's profiles, personal settings and feedback form.

## Impact

- `@lithium/core`: `settings.ts`, `notifications.ts`, `RATING_SOURCES`/`parseRatingSource` in `librarySort.ts`, `sendFeedback` in `feedback.ts`; `discover/tmdb.ts` takes the server's key. The web's `SettingsLayout`, `lib/channels.ts`, `lib/ratingPrefs.ts`, `lib/feedback.ts` and `lib/discover/` use them.
- `apps/appletv`: `app/profiles.tsx`; `app/(app)/settings/*`; `components/settings/`; `components/FeedbackDialog.tsx` (the `feedback` route goes); `lib/sidebar.ts`, `lib/ratings.ts`, `lib/session.tsx` (`setUser`), `lib/cast.ts` (receiver settings), `lib/discover.ts`.
- No server change.
