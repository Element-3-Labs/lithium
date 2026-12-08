# Tasks

- [x] 1.1 Server: `x-scope` on each non-public operation, from `Scope::allows`; test in `tests/it/api.rs`; `pnpm generate:api`.
- [x] 1.2 `lib/openapi.ts`: features (names, one-liners, order), field rows, examples, curl, admin marks.
- [x] 1.3 `/docs/api/` landing from `content/docs/api.md` plus feature cards; `/docs/api/[feature]`; the section's sidebar; `/docs/api/reference/` redirects.
- [x] 1.4 Links: docs overview, tokens, REST API page.
- [x] 1.5 Tests: `tests/site.test.ts` (every operation on exactly one feature page, every tag a page, anchors land, renderer units); e2e `tests/e2e/api-docs.mjs`; `tests/e2e/pages.mjs` covers the new routes.
