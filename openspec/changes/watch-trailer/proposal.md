## Why
People want to see a film's or a show's trailer from its page, in every app. Today a trailer plays only in Discover, for titles nobody has, and only where YouTube's web player runs (not on the Apple TV). A trailer file kept next to the media ("Heat (1995)-trailer.mkv") is even taken for a second copy of the film.

## What Changes
- A movie's or show's page gains **Watch trailer** in every app when it has one (on phones, in its "⋯").
- **Local trailer files first:** files named like Plex, Jellyfin and Radarr name them (`<name>-trailer.<ext>`, `trailer.<ext>`, a `trailers/` folder beside the media) belong to their title as its trailer, no longer as a copy or a title of their own.
- **Otherwise TMDB's trailer:** the YouTube trailer TMDB lists for the title, read with the title's details.
- **Where it plays:**
  - Web, desktop, phones, Android TV, Tizen, webOS, Xbox: a local trailer plays in Lithium's player; a YouTube one in the YouTube player Discover already uses.
  - Apple TV (no YouTube player on tvOS): the server fetches the YouTube trailer itself (yt-dlp) and the Apple TV plays it in its own player, like a local one.
- **Server:** prepares a trailer as one MP4 every player reads (a local file copied or converted once by FFmpeg; a YouTube one fetched by yt-dlp), kept in a cache of limited size, and serves it with ranges.

## Impact
- Server: scanner (trailer files), TMDB details (`videos`), a migration (trailer key, local trailer path), `tools` (yt-dlp downloaded on first use, like FFmpeg), new routes `POST /api/v1/items/{id}/trailer` and `GET /api/v1/items/{id}/trailer.mp4`, `ItemDetail.trailer`.
- Web: the title header's button and "⋯" entry, `TrailerPlayer` playing a file too.
- Apple TV: the button and a trailer screen in its player.
- Risks: fetching from YouTube goes against YouTube's terms and breaks when YouTube changes (yt-dlp is kept up to date on its own); recent YouTube needs a JavaScript runtime for some formats. Chosen by the product owner for the Apple TV only.
