## Why
Pages listed one to three of the projects Lithium is built on, and the Credits page left out many dependencies the server and apps rely on.

## What Changes
- Fourteen more projects, each a real dependency with its license from its own package: hyper, reqwest, notify, RustCrypto, ed25519-dalek, sysinfo, quick-xml, igd-next, Hickory DNS, zip, rusty-s3, russh, Sonner, Space Grotesk; a new "Backups" group on the Credits page.
- Longer, accurate lists on the feature, media, device and several docs pages.
- On wide pages the heading of the block stays in view beside a long list.

## Impact
- `apps/site/src/data/builtOn.ts`, `builtOn` lists in `src/content/**`, `BuiltOn.astro`.
