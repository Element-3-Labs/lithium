## Why
An episode's tile (Continue watching, Recently added) opened that episode's own page. People want to land
on its season, where Play starts or resumes the next episode not seen and the other episodes are listed.

## What Changes
- An episode tile shown as its show (show name, `S01E02 · title`) links to its season's page. Its menu still acts on the episode.
- The season page's main button is unchanged: "Resume S1 · E2 from …" for the episode in progress, else "Play" for the first one not watched.

## Impact
- Web: `components/PosterTile.tsx`; Apple TV: `apps/appletv/src/components/PosterTile.tsx`.
- e2e: `tests/e2e/back-goes-up.mjs` (the episode in Continue watching opens its season).
