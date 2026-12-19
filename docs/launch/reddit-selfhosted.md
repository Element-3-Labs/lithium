# r/selfhosted

Read the sidebar rules first: the subreddit limits self-promotion and may want new projects in a
specific thread or on a specific day. Say plainly that you made it. Flair: the one for a new
project or release, if offered. Add 2–3 screenshots or the clip (`assets/lithium.gif`).

**Title**

I built Lithium: a media server with show, movie and music monitoring and a download engine in one app (Apache-2.0)

**Body**

Hi all. The usual stack is a media server, Sonarr, Radarr, Lidarr, an indexer proxy and a
torrent client, each with its own users, settings and API keys to wire together. Lithium does
those jobs in one app.

- **One app, one set of users**: libraries, profiles and permissions in one place, nothing to connect.
- **Reads your folders as they are**: the file and folder names you already use, nothing moved.
- **Follows shows, movies and artists**, with quality profiles, a calendar and upgrades, and
  downloads with its built-in engine (you add your own sources; none ship with it).
- **Away from home without port forwarding**: encrypted, direct when possible, relayed otherwise.
- **Music in Subsonic and Jellyfin apps** (Symfonium, Feishin, Finamp, Amperfy…).
- **Runs on**: Docker (amd64, arm64, armv7), Linux and macOS servers, macOS and Linux desktop apps.
  Ready-made setups for Unraid, TrueNAS and CasaOS are in the repo.

Not there yet: TV apps (coming), Windows builds (paused). It's free, Apache-2.0, no account.

- Site: https://lithium.stream
- Code: https://github.com/Element-3-Labs/lithium
- Install: https://lithium.stream/docs/install/

I'd really like to know what would stop you from switching.
