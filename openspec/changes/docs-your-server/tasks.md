# Tasks

- [x] 1.1 `src/lib/docsVars.ts`: address normalization, derived values, platform detection, `fillHtml`.
- [x] 1.2 `DocsSettings.astro` at the top of each docs page (localStorage for address and platform, sessionStorage for the token, `#server=` prefill); `Var.astro` for non-Markdown pages.
- [x] 1.3 Placeholders in the docs content; the docs page fills them from the rendered HTML.
- [x] 1.4 App link with `#server=`; accent-colored sidebar group titles.
- [x] 1.5 Tests: parsing, values, placeholders known and none left in the build. Checked in Chrome: values apply live, invalid addresses are refused, the token stays in its tab, the prefill link works, no overflow at 375px.
