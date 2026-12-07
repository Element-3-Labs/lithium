#!/usr/bin/env node
// Writes the Lithium Server app's update feed (server-app.json) from the update signatures of a
// release: `node scripts/updater-json.mjs <version> <folder of .sig files> > server-app.json`.
// The desktop app's feed (latest.json) comes from tauri-action; the Server app has its own, so
// the two apps never read each other's updates. Asset names: Lithium-Server_<version>_<triple>.<ext>.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = 'Element-3-Labs/lithium'
// The updater's platform keys, by target triple and the bundle each one installs from.
const PLATFORMS = {
  'aarch64-apple-darwin': ['darwin-aarch64', '.app.tar.gz'],
  'x86_64-apple-darwin': ['darwin-x86_64', '.app.tar.gz'],
  'x86_64-unknown-linux-gnu': ['linux-x86_64', '.AppImage'],
  'x86_64-pc-windows-msvc': ['windows-x86_64', '.msi'],
}

/** The feed for `version`, from `signatures`: { [file name without .sig]: signature }. */
export function feed(version, signatures, date = new Date()) {
  const platforms = {}
  for (const [triple, [key, ext]] of Object.entries(PLATFORMS)) {
    const asset = `Lithium-Server_${version}_${triple}${ext}`
    const signature = signatures[asset]
    if (signature) platforms[key] = { signature: signature.trim(), url: `https://github.com/${REPO}/releases/download/v${version}/${asset}` }
  }
  if (!Object.keys(platforms).length) throw new Error(`no update signatures for ${version}`)
  return { version, notes: 'See the changes since the last release.', pub_date: date.toISOString(), platforms }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, folder] = process.argv.slice(2)
  if (!version || !folder) {
    console.error('usage: updater-json.mjs <version> <folder of .sig files>')
    process.exit(2)
  }
  const signatures = Object.fromEntries(
    readdirSync(folder)
      .filter((name) => name.endsWith('.sig'))
      .map((name) => [name.slice(0, -4), readFileSync(join(folder, name), 'utf8')]),
  )
  process.stdout.write(JSON.stringify(feed(version, signatures), null, 2) + '\n')
}
