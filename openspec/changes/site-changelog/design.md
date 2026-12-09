# Design

## Context

`CHANGELOG.md` (repo root) has `## <version> — <YYYY-MM-DD>` sections with `### New` / `### Fixed` lists, and `docs/RELEASING.md` makes it the release notes. The site already reads the root `Cargo.toml` with `?raw` (`src/data/version.ts`), and `version` is `PUBLIC_LITHIUM_VERSION` on a released build, else the Cargo version. Legal pages render markdown through content collections into a `.prose` block.

## Decisions

**1. Read the file with `?raw`, render with Astro's markdown.** `import changelog from '../../../../CHANGELOG.md?raw'`, as `version.ts` does for `Cargo.toml`. A pure function `releases(text, upTo)` splits it on `## ` headings into `{ version, date, body }`, drops the intro and every version greater than `upTo` (semver compare, numeric parts), and keeps order. Each `body` is rendered with the markdown renderer Astro already ships (`@astrojs/markdown-remark`'s `createMarkdownProcessor`), so lists, links and bold read as on GitHub. A content collection with a `file()` loader was the alternative; it gives one entry for the whole file, so the split would be needed anyway.

**2. Page layout.** The legal pages' frame (`wrap`, `h1`, `.prose`): title "Changelog", one line saying the apps update themselves and linking to Download, then per release an `h2` with `id="v<version>"` holding the version, and a `<time>` with the date in the legal pages' format. A release's `### New` / `### Fixed` stay `h3`.

**3. Links.** `releaseNotes` in `version.ts` becomes `/changelog/#v<version>` whenever `version` is known (also in dev, where it was undefined), so the pill and the download link work locally too. The footer's Project column gets "Changelog" after "Source code". `search.json.ts` gets the page if it lists pages explicitly.

## Risks / Trade-offs

- [A malformed heading in `CHANGELOG.md`] → the parser test covers the real file: every section has a version and a date, and the build fails if the newest released version has no section.
- [The site deployed between a release's commit and its publication] → the `upTo` filter hides the unreleased section.
