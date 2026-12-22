## 1. Web
- [x] 1.1 `lib/homeRows.tsx`: each section's tiles, shared by Home and its page
- [x] 1.2 `pages/home/[section].tsx`: a row's page (from the Rediscover page), Continue watching included
- [x] 1.3 Home: "Show all" links to the page; the in-place expansion and Row's grid mode go

## 2. Apple TV
- [x] 2.1 The same: `lib/homeRows.tsx`, `app/(app)/home/[section].tsx`, Home and Row

## 3. Checks
- [x] 3.1 e2e `apps/web/tests/e2e/home.mjs`: Recently added, Top watched and Rediscover open their pages; no row unfolds; an unknown row says so
