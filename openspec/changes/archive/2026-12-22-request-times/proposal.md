## Why

A request's list doesn't say when it was made (the admin's pending list says the day only), so a person can't tell an old request from a new one.

## What Changes

- Every listed request shows the date and time it was made, in the person's language: on the person's Requests page, on the admin's pending and answered lists, and on the Apple TV's Requests.

## Capabilities

### New Capabilities

### Modified Capabilities
- `requests`: each listed request shows when it was made.

## Impact

- `packages/core/src/format.ts` (`formatDateTime`); web `pages/requests.tsx`, `pages/server/[key]/requests.tsx`; Apple TV `app/(app)/requests.tsx`.
- e2e `apps/web/tests/e2e/requests.mjs`.
