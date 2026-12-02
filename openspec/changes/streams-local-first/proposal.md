# Proposal

## Why
A streaming library fills its catalog with hundreds of titles. Each title stays hidden until the indexers have been searched for it. Indexers get a small search budget (60 an hour by default), so a new library shows only a few dozen titles for most of a day. On Claudy, 45 of 672 titles were visible.

Streaming titles also mix with the person's own media everywhere: in Search, on Home and in the source picker. Catalog refills flood "Recently added". The person's own (non-torrent) media should come first, with streaming offered where it adds something (FR-2 unified search, FR-3 sources, FR-4 streaming, FR-7 torrent engine).

## What Changes
- **More titles visible:**
  - A streaming title whose first check hasn't run yet is listed, searched and counted, marked "Checking…". Titles checked and found with no release stay hidden.
  - List titles are checked in list order: trending and popular first.
  - A title added on demand gets its metadata and its indexer check at once. Today it waits behind the queue.
- **Search, local first:** results with a folder copy come first. Then come provider (TMDB) results, flagged "Stream" or "Checking…" when a streaming library holds them.
- **Local first on Play:** a title with a folder copy plays it without asking. The source picker lists folder copies first and describes a stream by its release (quality, seeders).
- **A Stream flag:** library tiles, Discover tiles and Calendar entries show it. `POST /items/present` also says whether a copy is a stream.
- **Stream now:** a movie or show in no library offers "Stream now" when a streaming library of its kind exists.
- **Home without catalog noise:** Recently added, Top watched, Rediscover and Now available leave out streaming libraries. Their own shelf stays.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `streaming-library`: unchecked titles visible, check order, checked at once on demand, stream flag, Stream now, local first on Play.
- `home-sections`: rows built from folder libraries only.
- `discover`: present says here or stream; tiles show the flag.
- `library-browsing`: Search shows folder copies first, then provider titles with stream flags.

## Non-goals
- Raising or persisting the indexer search budget.
- Free-text indexer searches from Search.
- Music streaming libraries.
