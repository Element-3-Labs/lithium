# Proposal: add-quality-profiles

## Why

Before Lithium can grab anything it must decide which release is right. That covers:
- the quality the owner wants;
- the language;
- the size;
- when an existing file should be upgraded, and when it's good enough.

This is PRD **FR-6** (profiles).

## What Changes

- **A quality ladder:** CAM < SDTV < DVD < 480p < 720p (HDTV < WEBRip < WEB-DL < Blu-ray) < 1080p (… < Remux) < 2160p (… < Remux). It is computed from the parsed release.
- **Quality profiles:**
  - Allowed qualities, and a cutoff (no upgrades past it).
  - Accepted audio languages ("any", or a list; MULTi counts as any).
  - Size limits per hour of runtime, with sensible defaults.
  - Minimum seeders for torrents.
  - Preferred words (with scores) and rejected words.
- **Defaults:** three ready-made profiles: "Any HD", "1080p" and "4K".
- **Decisions:**
  - Every release gets accepted or rejected, with plain reasons ("Not an allowed quality: 720p HDTV", "Too small for its runtime"…).
  - Accepted releases get a score; the best one is ranked first.
  - With an existing file, only real upgrades below the cutoff are accepted.
- **Libraries** get a default profile (used by monitoring in `add-monitoring`).
- **Search:** `GET /releases/search?profile=` returns each release's decision.
- **Web UI:** Settings → Quality profiles, and decisions shown in the test search.

## Capabilities

### New Capabilities
- `quality-profiles`: the quality ladder, profiles and release decisions.
