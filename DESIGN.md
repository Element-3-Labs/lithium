# Design system

> Draft. To be refined with `/impeccable init` before the first UI milestone (M1).

## Direction
- Dark-first, cinematic. Media artwork carries the color; chrome stays neutral.
- One accent color, used for focus and primary actions only.
- Motion is short and purposeful (focus scale, shelf scroll). No decorative animation.

## Foundations (to define)
- Color tokens (neutral scale, accent, semantic states), light and dark.
- Type scale with desktop and 10-foot (TV) variants.
- Spacing scale, radii, elevation.
- Focus style: shared by web UI and apps, readable from 3 meters.

Tokens live in `packages/tokens` and feed both Tailwind (web UI) and the React Native theme (apps).
