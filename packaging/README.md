# Install channels

Files for the places people install self-hosted apps from. Sending one to its store or index is a
pull request made only with the owner's OK, one channel at a time.

| Channel | Files | Updated per release | Listed |
|---|---|---|---|
| Unraid Community Apps | `unraid/lithium.xml` | No: the image's `latest` tag | Not yet: needs a forum support thread and the CA form |
| CasaOS (and "Install a customized app") | `casaos/docker-compose.yml` | No | [Pull request #1240](https://github.com/IceWhaleTech/CasaOS-AppStore/pull/1240), with its own pinned copy |
| Umbrel | `umbrel/umbrel-app.yml`, `umbrel/docker-compose.yml` | The store pins a version and digest in its PR | Not yet: a community app store repository, or an app request |
| TrueNAS (Apps → Discover → Install via YAML) | `truenas/compose.yaml` | No | [Pull request #7002](https://github.com/truenas/apps/pull/7002) (`ix-dev/community/lithium`), issue #7001 |
| Homebrew cask | `homebrew/lithium.rb.tmpl` | Yes: rendered as a release asset, which the tap picks up within 6 hours | [Element-3-Labs/homebrew-tap](https://github.com/Element-3-Labs/homebrew-tap): `brew install --cask element-3-labs/tap/lithium` |
| winget | `winget/*.yaml.tmpl` | Yes, once releases have the Windows installer again | Not yet: no Windows installer |
| Flathub | `flathub/computer.lithium.desktop.yml.tmpl` | Yes | Not yet: Flathub wants a build from source and some history |

The `.tmpl` files are filled by `node scripts/packaging.mjs <version> <release files> <out>`:
`{{version}}`, and `{{sha256 <file name>}}` with that file's SHA-256 (after `{{version}}` is filled
in the name). A template whose files aren't in the release is skipped and said so.
`node --test scripts/packaging.test.mjs` checks every file here.

The container apps run the image `ghcr.io/element-3-labs/lithium` on port 8730, with its data in
`/data` and the media folder in `/media`.
