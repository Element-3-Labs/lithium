# Tasks

## 1. Content
- [x] 1.1 `docs` collection in `content.config.ts`. Pages: Overview, Install & run, Configuration, Networking & remote access, REST API, API tokens & scopes, Agents & MCP.
- [x] 1.2 `src/pages/docs/[...slug].astro`: a sidebar by group, the article and a next-page link. Styles for code blocks and tables.

## 2. API reference
- [x] 2.1 Commit `packages/api-client/openapi.json`: remove it from `.gitignore`, and add it to CI's drift check.
- [x] 2.2 `src/pages/docs/api/reference.astro`, generated from the document: operations by tag, with parameters, request body, responses and public marks.

## 3. Navigation
- [x] 3.1 "Docs" in the header nav (with an icon) and "Documentation" in the footer.
- [x] 3.2 A link to the MCP docs from Settings → Agents & API in the app.

## 4. Checks
- [x] 4.1 Site tests: `LITHIUM_*` variables, Control writes, MCP tools, and one reference entry per operation.
- [x] 4.2 Typecheck, tests, e2e `pages.mjs` (Chrome), screenshot review at 1440 and 375, impeccable audit.
