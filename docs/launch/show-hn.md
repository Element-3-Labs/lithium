# Show HN

Hacker News asks for something people can try now, a plain title starting with "Show HN:", no
marketing words, and the author answering in the comments. Post the repository or the website,
then add the first comment below yourself.

**Title**

Show HN: Lithium – a self-hosted media server with monitoring and downloads built in

**URL**

https://github.com/Element-3-Labs/lithium

**First comment**

Hi HN. Lithium is a media server for your own movies, shows and music, with the jobs people usually
add around one (following new episodes, films and albums, searching your sources, downloading)
built into the same app. One server, one set of users, no API keys between apps.

What's in it today:

- A Rust server (axum, SQLite, FFmpeg) with a web app, and desktop apps for macOS and Linux that
  can run the server or connect to one. Linux builds for x64, arm64 and 32-bit Arm, and a Docker image.
- Remote access without port forwarding, through iroh: direct when the network allows, an
  encrypted relay otherwise, no account with us.
- Music works in Subsonic and Jellyfin music apps (Symfonium, Feishin, Finamp…).
- An MCP server, so an AI agent you trust can use your library within a token's scope.
- The core is content-neutral: it ships no indexers or sources; you add your own.

TV apps (Android TV, Apple TV, Samsung, LG, Xbox) are on the way, and Windows builds are paused
for now. It's Apache-2.0 and free, with no account.

I'd love to hear what breaks for you, and what you'd need to switch.
