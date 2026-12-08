## Why
The sponsor thanks' confetti moved like a machine: one even ring, the same curve for every piece. And it only fired if the name crossed an exact line at the middle of the window, so a fast scroll or a reload below it missed it.

## What Changes
- Each piece is simulated: thrown up unevenly from the avatar, slowed by the air, falling at a gentle top speed while swaying and flipping, in mixed shapes and sizes with staggered starts, fading as it settles (about 2–3 s). Pieces remove themselves.
- It fires once the name is anywhere in the top half of the window. Still none under reduced motion.

## Impact
- `apps/site/src/components/SponsorThanks.astro`.
