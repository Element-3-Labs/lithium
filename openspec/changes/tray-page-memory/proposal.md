## Why
The desktop's tray player window shares the app's storage, so its page (`/tray`) was saved as the app's last page. On the next start the main window reopened on it, the tray page sent it Home, and Home restored it again: a reload loop (a blank main window, the tray flashing).

## What Changes
- The tray page is never remembered as the last page, like the voice window's.

## Capabilities
### Modified Capabilities
- `web-ui`: the last page an app reopens on is never a sign-in page or a desktop side window's.

## Impact
`apps/web/src/lib/remember.ts` and its test.
