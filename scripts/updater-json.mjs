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

const NO_NOTES = 'See the changes since the last release.'

/** `version`'s section of CHANGELOG.md (its "## <version> …" heading left out), or null. */
export function changelogNotes(version, changelog) {
  const sections = changelog.split(/^(?=## )/m)
  const section = sections.find((s) => s.startsWith(`## ${version} `) || s.trimEnd() === `## ${version}`)
  return section ? section.slice(section.indexOf('\n') + 1).trim() || null : null
}

/** The feed for `version`, from `signatures`: { [file name without .sig]: signature }. */
export function feed(version, signatures, date = new Date(), notes = NO_NOTES) {
  const platforms = {}
  for (const [triple, [key, ext]] of Object.entries(PLATFORMS)) {
    const asset = `Lithium-Server_${version}_${triple}${ext}`
    const signature = signatures[asset]
    if (signature) platforms[key] = { signature: signature.trim(), url: `https://github.com/${REPO}/releases/download/v${version}/${asset}` }
  }
  if (!Object.keys(platforms).length) throw new Error(`no update signatures for ${version}`)
  return { version, notes, pub_date: date.toISOString(), platforms }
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
  const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')
  const notes = changelogNotes(version, changelog) ?? NO_NOTES
  process.stdout.write(JSON.stringify(feed(version, signatures, new Date(), notes), null, 2) + '\n')
}
