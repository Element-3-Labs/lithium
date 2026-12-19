# Install channels

Files for the places people install self-hosted apps from. Sending one to its store or index is a
pull request made only with the owner's OK, one channel at a time.

| Channel | Files | Updated per release |
|---|---|---|
| Unraid Community Apps | `unraid/lithium.xml` | No: the image's `latest` tag |
| CasaOS (and "Install a customized app") | `casaos/docker-compose.yml` | No |
| Umbrel | `umbrel/umbrel-app.yml`, `umbrel/docker-compose.yml` | The store pins a version and digest in its PR |
| TrueNAS (Apps → Discover → Install via YAML) | `truenas/compose.yaml` | No |
| Homebrew cask | `homebrew/lithium.rb.tmpl` | Yes: rendered as a release asset |
| winget | `winget/*.yaml.tmpl` | Yes, once releases have the Windows installer again |
| Flathub | `flathub/computer.lithium.desktop.yml.tmpl` | Yes |

The `.tmpl` files are filled by `node scripts/packaging.mjs <version> <release files> <out>`:
`{{version}}`, and `{{sha256 <file name>}}` with that file's SHA-256 (after `{{version}}` is filled
in the name). A template whose files aren't in the release is skipped and said so.
`node --test scripts/packaging.test.mjs` checks every file here.

The container apps run the image `ghcr.io/element-3-labs/lithium` on port 8730, with its data in
`/data` and the media folder in `/media`.
