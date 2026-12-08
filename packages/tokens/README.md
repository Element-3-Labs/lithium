# @lithium/tokens

The design tokens of [DESIGN.md](../../DESIGN.md), for the apps that can't read the web UI's CSS (the Apple TV app). Sizes are CSS pixels at the desktop scale; TV apps multiply them by `tvScale`.

The web UI keeps its own CSS variables (`apps/web/src/styles.css`); `apps/web/tests/tokens.test.ts` fails when the two differ.

`mixOklab` is CSS `color-mix(in oklab, …)`, for the surface steps derived from an artwork ground.
