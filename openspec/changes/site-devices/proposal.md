## Why

Using Lithium on a phone is a key feature, but the website only mentions it in a section of the apps page. Visitors also can't see what Lithium looks like on a tablet or a phone.

## What Changes

- A **Devices** menu in the site header, next to Media, with a page each for Desktop, Tablet and Mobile (`/devices/<id>/`). Desktop and Tablet pages show the matching screenshots; phone and tablet screenshots sit in a device frame.
- A homepage section, "Your whole library, in your pocket", with two phone screenshots, linking to the Mobile page and the phone guide.
- "Phones & tablets" in the platforms list.
- New phone and tablet screenshots, captured by `scripts/screenshots-devices.mjs` from the demo server, playing *The Simple Life* by Josh Woodward (CC BY, now credited). The site README records that album as the fixed choice for these captures: its warm cover matches the site's colours.
- The header shows its full navigation from `lg` (the menu button below that) and its icons from `xl`, so the extra menu fits.
- Web app fix found while capturing: the music bar's timeline was crushed on tablet widths; with a full player, the bar keeps the thin progress line up to `lg`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `website`: a Devices menu and pages, and the phone on the homepage.

## Impact

- `apps/site`: `src/layouts/Base.astro`, `src/data/site.ts`, `src/content.config.ts`, `src/content/devices/*.yaml`, `src/components/{TopicPage,DeviceFrame}.astro`, `src/pages/[media].astro`, `src/pages/devices/[device].astro`, `src/pages/index.astro`, `scripts/`, screenshots, credits, README.
- `apps/web`: `components/player/MusicBar.tsx`.
