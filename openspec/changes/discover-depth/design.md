## Context
Discover runs in the client against public APIs (TMDB with the built-in key, TVmaze, ListenBrainz, MusicBrainz). This change keeps that model.

## Decisions
- **Trailers**: TMDB `videos`; the first YouTube `Trailer`, official first. Played in a dialog through `youtube-nocookie.com/embed`, with a "Watch on YouTube" link as fallback (embeds can refuse to play inside some web views).
- **Album previews**: MusicBrainz gives the track list (first release of the group, with recordings); the iTunes Search API (CORS open, no key) gives 30-second `previewUrl`s, matched by normalised title, then by position. Deezer was rejected: no CORS. One `<audio>` element plays one preview at a time.
- **Shows**: TVmaze embeds `seasons`, `episodes` and `nextepisode`. The next season is the first season after the current one with a future premiere date, or one without a date (announced).
- **Library shows**: the app looks the show up on TVmaze by its TheTVDB or IMDb id and shows the same next-airing line; nothing when unknown or ended.
- **Search**: TMDB `/search/movie` and `/search/tv` (TVmaze `/search/shows` without a key), MusicBrainz release-group and artist search. Results pass the kids age filter.
- **Row pages**: `/discover/<row>?kind=&genre=`; TMDB rows load further pages (up to 10); other rows show their full list.
- **Server choice**: the dialog lists the servers that let the person ask; the picker shows only when there are several. "Add" vs "Send request" follows the chosen server.
- **Back**: shown when the router history has an earlier entry and the page isn't Home. Mouse buttons 3/4 are handled only in the desktop shell (browsers already do).

## Risks / Trade-offs
- iTunes matching is by search and may pick another edition; tracks then show without a preview.
- YouTube embeds may not play inside Tauri's macOS web view; the link opens it in the browser.
