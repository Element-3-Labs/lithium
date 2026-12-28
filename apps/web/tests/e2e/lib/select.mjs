// What run.mjs runs: the scripts there are, those a change needs (lib/areas.mjs), and how they're
// split across machines.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { affected, importers } from './areas.mjs'

/** Every script's name. */
export const allScripts = (dir) => readdirSync(dir).filter((f) => f.endsWith('.mjs') && !['run.mjs', 'fixture.mjs'].includes(f)).map((f) => f.slice(0, -4)).sort()

/** The helpers a script imports (`lib/x.mjs`), through others too. */
export function helpers(dir, name) {
  const found = new Set()
  const visit = (file) => {
    const inLib = file.startsWith('lib/')
    for (const [, to] of readFileSync(join(dir, file), 'utf8').matchAll(/(?:from|import)\s*\(?\s*'\.\/([\w./-]+\.mjs)'/g)) {
      const path = inLib ? `lib/${to}` : to
      if (!path.startsWith('lib/') || found.has(path)) continue
      found.add(path)
      visit(path)
    }
  }
  visit(`${name}.mjs`)
  return [...found]
}

/** The scripts this checkout's changes need, against `ref` (default: where it left origin/main): committed or not, new files too. */
export function affectedHere(repo, dir, ref) {
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const from = ref ?? git('merge-base', 'origin/main', 'HEAD').trim()
  const list = (...args) => git(...args).split('\0').filter(Boolean)
  // A moved file counts at both places.
  const changed = [...new Set([...list('diff', '-z', '--name-only', '--no-renames', from), ...list('ls-files', '-z', '--others', '--exclude-standard')])].sort()
  const before = (file) => {
    try {
      return git('show', `${from}:${file}`)
    } catch {
      return null
    }
  }
  const now = (file) => (existsSync(join(repo, file)) ? readFileSync(join(repo, file), 'utf8') : null)
  return { from, changed, ...affected(changed, { scripts: allScripts(dir), uses: (name) => helpers(dir, name), importedBy: importers(repo), before, now }) }
}

/** The scripts of shard `index` of `count`: longest first, each to the shard with the least to do. A script not timed yet counts as a minute. */
export function shard(names, seconds, index, count) {
  const shards = Array.from({ length: count }, () => ({ names: [], total: 0 }))
  const cost = (name) => seconds[name] ?? 60
  for (const name of [...names].sort((a, b) => cost(b) - cost(a) || a.localeCompare(b))) {
    const least = shards.reduce((a, b) => (b.total < a.total ? b : a))
    least.names.push(name)
    least.total += cost(name)
  }
  return shards[index].names
}
