## Why
Supporters are thanked only on the donate page's board. The homepage should thank them where everyone sees it, one at a time.

## What Changes
- A "Thank you" section above the homepage's donation call: one public supporter from `/api/board`, picked at random on each visit, with their avatar (initials when there's none), their name linking to their GitHub profile, and how many supporters keep Lithium free.
- Hidden when the board lists no public supporter or can't be read.
- In dev (no Pages Functions), made-up sponsors stand in, marked "Sample sponsor, dev only".
- The privacy policy says public supporters also appear, one at a time, on the home page.

## Impact
- New `SponsorThanks.astro` and `src/lib/thanks.ts` (with tests); `index.astro`; `privacy.md`.
- A local static preview logs the board's 502 on the homepage too (as /donate already does); deployed, Pages Functions answer it.
