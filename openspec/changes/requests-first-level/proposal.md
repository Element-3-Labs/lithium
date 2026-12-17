## Why
Answering requests is something an admin does often, yet Requests sits inside the People group of a server's pages, closed at first. It belongs with what the server is getting, next to Wanted.

## What Changes
- In a server's list of pages, Requests moves from People to the first level, right under Wanted, with the number waiting on its row.
- Groups no longer show a number waiting: no page in them has one.
- Phones already list Requests at the first level; the Apple TV app has no server pages.

## Capabilities
### Modified Capabilities
- `settings-navigation`: where Requests is, and where its number shows.

## Impact
- `apps/web/src/components/ServerLayout.tsx`, `SideNav.tsx`, `apps/web/tests/e2e/requests.mjs`, the website's Requests guide.
