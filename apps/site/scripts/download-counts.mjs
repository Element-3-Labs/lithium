// Sends GitHub's download count of every release file to PostHog, as one `github_downloads` event
// per file (`total` is GitHub's running count; the dashboard takes the latest one). Counts every
// download, not only clicks on the site. Run daily by .github/workflows/download-counts.yml:
// GITHUB_TOKEN=… node scripts/download-counts.mjs   (DRY_RUN=1 prints instead of sending)
import assert from 'node:assert/strict'
import { releaseAsset } from '../src/lib/releaseAsset.ts'

const REPO = 'Element-3-Labs/lithium'
const POSTHOG = { host: 'https://eu.i.posthog.com', key: 'phc_nQffPSLu4kEFhCSCT4Vcjqy49TrU9nm3dHuaaszZzrpW' }

// The file names this relies on (Tauri bundles, server archives); anything else is skipped.
assert.deepEqual(releaseAsset('Lithium_0.1.0_aarch64.dmg'), { app: 'desktop', platform: 'macos', arch: 'arm64', format: 'dmg', version: '0.1.0' })
assert.deepEqual(releaseAsset('Lithium_0.1.0_x64_en-US.msi'), { app: 'desktop', platform: 'windows', arch: 'x64', format: 'msi', version: '0.1.0' })
assert.equal(releaseAsset('Lithium_0.1.0_amd64.deb')?.platform, 'linux')
assert.deepEqual(releaseAsset('lithium-server-0.1.0-x86_64-pc-windows-msvc.zip'), { app: 'server', platform: 'windows', arch: 'x64', format: 'zip', version: '0.1.0' })
for (const skipped of ['Lithium_0.1.0_amd64.AppImage.sig', 'latest.json', 'Lithium_x64.app.tar.gz', 'ffmpeg-x86_64-apple-darwin.gz', 'SHA256SUMS']) assert.equal(releaseAsset(skipped), null, skipped)

const headers = { accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN && { authorization: `Bearer ${process.env.GITHUB_TOKEN}` }) }
const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, { headers })
if (!res.ok) throw new Error(`GitHub answered ${res.status}: ${await res.text()}`)
const releases = await res.json()

const timestamp = new Date().toISOString()
const batch = releases.flatMap((r) =>
  r.assets.flatMap((a) => {
    const asset = releaseAsset(a.name)
    return asset ? [{ event: 'github_downloads', distinct_id: 'github-releases', timestamp, properties: { ...asset, file: a.name, total: a.download_count, $process_person_profile: false } }] : []
  }),
)

if (process.env.DRY_RUN) {
  for (const e of batch) console.log(e.properties.file, e.properties.total)
} else {
  const sent = await fetch(`${POSTHOG.host}/batch/`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: POSTHOG.key, batch }) })
  if (!sent.ok) throw new Error(`PostHog answered ${sent.status}: ${await sent.text()}`)
  console.log(`Sent ${batch.length} release files.`)
}
