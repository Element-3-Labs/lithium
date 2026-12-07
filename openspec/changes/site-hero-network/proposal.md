# Proposal

## Why

The homepage hero's background was a tilted wall of posters: pretty, but it said nothing about how Lithium works. One server at home serving every screen, and friends away, is the product's core idea, and the hero is where to show it.

## What Changes

- **A network drawing behind the hero:** around the headline, a few devices (a TV, a laptop, a tablet) are linked by thin curves to the app screenshot below (first drawn to a server box under the buttons; the screenshot now plays that part). A friend’s phone outside the home has a dashed link.
- **Wireframe style:** plain, faint outlines with no labels or detail, so it stays a background. The moving pulses are the only amber.
- **Data flow:** short amber pulses run from the server to each device, each on its own rhythm, and each device's outline lights up as its pulse lands.
- **Fits each width:** the TV and laptop beside the headline show only from 1360 px wide. The drawing scales down on smaller screens, and the page never scrolls sideways.
- **Reduced motion:** no pulses and no blinking.
- **Removed:** the poster wall (`PosterWall.astro` and its styles).

## Capabilities

### Modified Capabilities
- `website`: the homepage hero's background.

## Impact

- `apps/site`: `components/HomeNetwork.astro` (new), `pages/index.astro`, `styles/site.css`, `components/PosterWall.astro` (removed).
