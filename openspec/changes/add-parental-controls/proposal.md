# Proposal: add-parental-controls

## Why

A household server is shared with children. The owner wants kids profiles that only see what suits their age, enforced by the server on every path (browsing, search, continue watching, streaming), and easy to switch to on the family TV.

Implements the "max content rating (parental)" permission of PRD **FR-15**.

## What Changes

- **Content ratings:**
  - Movies get their certification from TMDB in the metadata region, falling back to US.
  - Shows get theirs from TMDB content ratings when a TMDB key is set.
  - Each rating is mapped to a minimum age.
  - Admins can set or reset a rating by hand; a manual rating is never overwritten.
- **Kids profiles:** a `user` account can have a maximum age. Such a profile:
  - sees only movies and shows rated at or below it; unrated ones are hidden;
  - keeps music and other libraries as library access already allows;
  - appears on the profile switcher even without a PIN.
- **Existing libraries** get ratings in the background, without a full metadata refresh.
- **Web UI:**
  - a kids-profile choice in the user dialog;
  - a rating badge on item pages;
  - a manual rating dialog for admins.

## Non-goals

Per-library parental settings, blocking by genre or keyword, time limits, ratings for music.

## Capabilities

### New Capabilities
- `parental-controls`: content ratings, kids profiles and their enforcement.

### Modified Capabilities
- `metadata`: providers also supply content ratings.
