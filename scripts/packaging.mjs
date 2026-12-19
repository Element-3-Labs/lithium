// Fills packaging/'s templates for a release: {{version}}, then {{sha256 <file>}} with that release
// file's SHA-256. Writes <out>/<channel>-<name> (the template's name without .tmpl). A template whose
// files aren't in <assets> skips its whole channel, said so (e.g. winget while releases have no Windows installer).
// node scripts/packaging.mjs <version> <assets dir> <out dir>
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PACKAGING = fileURLToPath(new URL('../packaging/', import.meta.url))

/** Every template, as [channel, file name]. */
export const templates = (root = PACKAGING) =>
  readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => readdirSync(join(root, d.name)).filter((f) => f.endsWith('.tmpl')).map((f) => [d.name, f]))

/** The template filled, or the release files it needs that aren't in `assets`. */
export function fill(text, version, assets) {
  const withVersion = text.replaceAll('{{version}}', version)
  const missing = []
  const out = withVersion.replace(/\{\{sha256 ([^}]+)\}\}/g, (_, file) => {
    const path = join(assets, file)
    if (!existsSync(path)) return missing.push(file), ''
    return createHash('sha256').update(readFileSync(path)).digest('hex')
  })
  if (/\{\{/.test(out)) throw new Error(`unknown placeholder in: ${out.match(/\{\{[^}]*\}\}/)[0]}`)
  return missing.length ? { missing } : { text: out }
}

/** Writes each channel's filled templates to `out`, all of a channel or none; returns one line per channel. */
export function render(version, assets, out, root = PACKAGING) {
  mkdirSync(out, { recursive: true })
  const channels = Map.groupBy(templates(root), ([channel]) => channel)
  return [...channels].map(([channel, files]) => {
    const filled = files.map(([, file]) => [`${channel}-${file.slice(0, -'.tmpl'.length)}`, fill(readFileSync(join(root, channel, file), 'utf8'), version, assets)])
    const missing = filled.flatMap(([, r]) => r.missing ?? [])
    if (missing.length) return `${channel}: skipped, not in the release: ${missing.join(', ')}`
    for (const [name, r] of filled) writeFileSync(join(out, name), r.text)
    return `${channel}: ${filled.map(([name]) => name).join(', ')}`
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, assets, out] = process.argv.slice(2)
  if (!/^\d+\.\d+\.\d+/.test(version ?? '') || !assets || !out) {
    console.error('usage: node scripts/packaging.mjs <version> <assets dir> <out dir>')
    process.exit(2)
  }
  console.log(render(version, assets, out).join('\n'))
}
