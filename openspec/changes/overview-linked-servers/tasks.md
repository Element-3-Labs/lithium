## 1. Overview panel
- [x] 1.1 `components/overview/LinkedServers.tsx`: both lists from `/linked-servers` and `/server-links`, names linking to Settings → Linked servers, no panel without links
- [x] 1.2 Mount it on the Status tab, after Now playing

## 2. Tests
- [x] 2.1 e2e `apps/web/tests/e2e/linked-servers.mjs`: each overview shows the link and its state; a name opens Linked servers
