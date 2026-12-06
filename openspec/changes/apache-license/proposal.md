## Why
Lithium is under the FSL-1.1-ALv2, which is not an OSI-approved license. Fiscal hosts such as Open Source Collective only take open-source projects, and the project welcomes forks anyway. Every commit has one author, so the license can change now without asking anyone.

## What Changes
- The license becomes Apache-2.0: `LICENSE` holds its text and `NOTICE` the copyright line (Olivier Bossel).
- Every package and crate declares `Apache-2.0`, and so does the API description.
- Contribution terms: contributions come under the license itself (its section 5). The separate relicensing grant and the confirmation line in pull requests are dropped.
- The README, the website (home, footer, terms) and the product docs say "open source under the Apache License 2.0". Earlier releases keep the license they were published under.
- The trademark policy is unchanged: the license gives no right to the name or logo.

## Impact
- Repo: `LICENSE`, `NOTICE`, `CONTRIBUTING.md`, `README.md`, `PRODUCT.md`, `docs/PRD.md`, package and crate manifests, `packages/api-client/openapi.json`.
- Site: home, footer, terms, `site.test.ts`. Unarchived `website-refresh` spec delta updated to match.
