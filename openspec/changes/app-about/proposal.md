## Why

The profile menu opens with Switch profile, a rare action, while the servers a person manages sit at the bottom. And nothing in the app says which version or build is running: people filing a bug, or checking that an update landed, have to dig into a feedback report.

## What Changes

- The profile menu starts with a new "About {version}" item (for example "About 0.5.2"), which opens `/about`, then "Servers you manage"; Switch profile moves last. The phone You hub ends with About and Switch profile.
- The About page shows the app's version, commit, build time, the platform it runs on (desktop app, TV app or web page) and its build mode. It also shows each signed-in server's version and OS, and links to what's new in this version (lithium.stream changelog), the source code and the license.
- The web build records the commit (`GITHUB_SHA` in CI, else `git rev-parse`) and the build time, next to the version it already records.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `web-ui`: profile menu order, and the About page.

## Impact

- `apps/web/src/components/AppNav.tsx`, `apps/web/src/pages/about.tsx`, `apps/web/vite.config.ts`, `apps/web/src/env.d.ts`.
- e2e: new `apps/web/tests/e2e/about.mjs`.
