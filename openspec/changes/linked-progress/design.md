# Design

## Context
`linked::sync` checks each link every minute and copies its catalog when its stamp changed.
`image_file` fetches a linked title's image on its first request and stores it. `Jobs` already drives
the Jobs page and the pills.

## Decisions
- **One job per link, only when something is copied.** The minute's check starts none, so no pill
  flashes. The posters follow in a task of their own: the link's API answers once the info is in.
- **Posters ahead, 4 at a time.** `linked-metadata` rejected downloading them during the sync for the
  burst of 1000+ requests; 4 at a time over the one connection is no burst, and it is the only way to
  have progress to show. Movies, shows, seasons and videos; not episodes, whose pictures are many and
  seldom seen. Libraries that keep no artwork are skipped.
- **Offline:** the first unreachable poster ends the run as incomplete and marks the link
  unreachable; the check that finds it back starts the posters again. A refused poster is skipped.
- **The count is a query** (`linked::MISSING_POSTER`), reported only while the link's job is live, so
  nothing new is stored. The `linked.progress` event keeps it current between reloads.
- **Movies with a file here** take the linked info through the same `copy_info`, only while they are
  unmatched, have no NFO and no TMDB key is set. Their `match_key` stays: their own file's scan must
  still find them.

## Risks / Trade-offs
- The linking server stores every poster, about 1,200 files for 1,200 movies. A title updated on
  its server has its poster fetched again.
- Two copies close together list two runs on the Jobs page.
