// What run.mjs runs: the scripts there are, those a change needs (lib/areas.mjs), and how they're
// split across machines.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { branchPoint } from '../../../../../scripts/build-cache.mjs'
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

/** The scripts asked for by name, or by a word of their name. */
export function named(asked, all) {
  const found = asked.map((name) => (all.includes(name) ? [name] : all.filter((script) => script.split('-').includes(name))))
  const unknown = asked.filter((_, i) => !found[i].length)
  if (unknown.length) throw new Error(`no such script: ${unknown.join(', ')}`)
  return [...new Set(found.flat())]
}

let imports
/** What `affected` needs to know of this checkout. */
const context = (repo, dir) => ({ scripts: allScripts(dir), uses: (name) => helpers(dir, name), importedBy: (imports ??= importers(repo)), now: (file) => (existsSync(join(repo, file)) ? readFileSync(join(repo, file), 'utf8') : null) })

/** For lib/passed.mjs: which scripts the files that differ from another version ask for. A Set, or null for every one. */
export function picker(repo, dir) {
  const here = context(repo, dir)
  return (changed, versions) => {
    // Its text, when it was committed: git finds it by its hash.
    const before = (file) => {
      try {
        return versions[file] ? execFileSync('git', ['cat-file', 'blob', versions[file]], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }) : null
      } catch {
        return null
      }
    }
    const found = affected(changed, { ...here, before })
    return found.all ? null : new Set(found.scripts.keys())
  }
}

/** The scripts this checkout's changes need, against `ref` (default: where it left main): committed or not, new files too. */
export function affectedHere(repo, dir, ref) {
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const from = ref ?? branchPoint(repo)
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
  return { from, changed, ...affected(changed, { ...context(repo, dir), before }) }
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
