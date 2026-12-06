# Proposal

## Why

The homepage gives big sections to seven features. Scores, music, the household and the Raycast extension are only chips or a passing point, though visitors weigh them when they choose a media server.

## What Changes

- **Four new big sections** on the homepage:
  - Scores you can trust (new `ScoreSources` diagram);
  - Music that sounds right (the `music` screenshot);
  - Lithium in Raycast, marked "Coming soon" (new `RaycastCommands` diagram);
  - One home, everyone their own (the `household` screenshot).
- **"Coming soon" on highlights:** homepage sections take an optional `soon` flag, which shows the tag beside the heading.
- **The Remote section** no longer mentions Raycast, which now has its own section.
- **The library and navigation feature pages** use the two new diagrams.

## Non-goals

- Changing the other sections or the "And a lot more" chips.
- Deploying (only when asked).

## Capabilities

### Modified Capabilities
- `website`: the homepage highlights scores, music, the household and Raycast.

## Impact

- `apps/site`: the homepage, two diagrams, `Visual.astro`, `content.config.ts`, `library.yaml`, `navigation.yaml`.
