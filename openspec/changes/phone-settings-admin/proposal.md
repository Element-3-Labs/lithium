## Why

On a phone, Settings shows eight wrapping tabs above each section, and a server's administration stacks up to three rows of tabs over pages made for a big screen. A phone is for the quick things: answering requests, following downloads, checking the server is fine.

## What Changes

- On phones, `/settings` is a list of its sections; each opens as a page of its own (Account at `/settings/account`), with Back to the list. The "Settings for" server pills become a menu. Settings cards have tighter padding on phones.
- On phones, a server shows three sections: Status, Requests and Downloads. Its other pages (settings, libraries, users, jobs, wanted, matches, the other Overview tabs) say they are made for a bigger screen, with a link back to the status; they are not removed, and a wider window shows them.
- A download's name takes its own line on phones, its actions below it.
- Tablets and desktops are unchanged.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: phone settings and server pages.

## Impact

`apps/web`: `components/SettingsLayout.tsx`, `components/ServerLayout.tsx`, `components/ServerSettingsLayout.tsx`, `pages/settings/account.tsx`, `pages/server/[key]/downloads.tsx`, tests.
