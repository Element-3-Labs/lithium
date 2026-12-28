// What passed, on which files: a script isn't run again until something it's about changes. Shared by
// every worktree: ~/.cache/lithium/e2e-passed holds a file for each version of the code, the newest 50.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const KEEP = 50
/** Documents and unit tests: no script's result depends on them. */
const APART = /^(docs|openspec)\/|\.md$|\.test\.[mjt]+sx?$/

/** The code as it is now, uncommitted and new files too: `{ path: git's hash of it }`. `settings` count as files. */
export function codeFiles(root, settings = {}) {
  const git = (args, input) => execFileSync('git', args, { cwd: root, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 })
  const list = (...args) => git(args).split('\0').filter(Boolean)
  const files = new Map(list('ls-files', '-s', '-z').map((line) => [line.slice(line.indexOf('\t') + 1), line.split(' ')[1]]))
  const edited = new Set([...list('diff-files', '-z', '--name-only'), ...list('ls-files', '-z', '--others', '--exclude-standard')])
  const there = [...edited].filter((path) => statSync(join(root, path), { throwIfNoEntry: false })?.isFile())
  for (const path of edited) files.delete(path)
  const hashes = there.length ? git(['hash-object', '--stdin-paths'], `${there.join('\n')}\n`).trim().split('\n') : []
  there.forEach((path, i) => files.set(path, hashes[i]))
  return Object.fromEntries([...[...files].filter(([path]) => !APART.test(path)), ...Object.entries(settings)].sort(([a], [b]) => (a < b ? -1 : 1)))
}

export const keyOf = (files) => createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 20)

/** The memory in `dir`, for the code `files`. */
export function passedScripts(dir, files) {
  const key = keyOf(files)
  const at = (k) => join(dir, `${k}.json`)
  const versions = () => (existsSync(dir) ? readdirSync(dir).filter((f) => /^[\da-f]{20}\.json$/.test(f)).map((f) => f.slice(0, -5)) : [])
  const read = (k) => {
    try {
      return JSON.parse(readFileSync(at(k), 'utf8'))
    } catch {
      // Never written, or cleaned meanwhile.
      return { files: {}, passed: [] }
    }
  }
  return {
    key,
    /** Those of `names` that passed on this very code. */
    same: (names) => {
      const { passed } = read(key)
      return names.filter((name) => passed.includes(name))
    },
    /**
     * Those of `names` that passed on a version that differs only by files they aren't about: always
     * compared with the version they ran on. `picks(changed, before)`: the Set of scripts these files
     * ask for, or null for every one; `before`: that version's files.
     */
    still(names, picks) {
      const left = new Set(names)
      for (const k of versions()) {
        const { files: before, passed } = read(k)
        const mine = passed.filter((name) => left.has(name))
        if (!mine.length) continue
        const changed = [...new Set([...Object.keys(before), ...Object.keys(files)])].filter((path) => before[path] !== files[path])
        const asked = changed.length ? picks(changed, before) : new Set()
        if (asked) for (const name of mine) if (!asked.has(name)) left.delete(name)
      }
      return names.filter((name) => !left.has(name))
    },
    add(names) {
      if (!names.length) return
      mkdirSync(dir, { recursive: true })
      const aside = join(dir, `.${key}-${process.pid}`)
      writeFileSync(aside, JSON.stringify({ files, passed: [...new Set([...read(key).passed, ...names])].sort() }))
      renameSync(aside, at(key))
      const used = (k) => statSync(at(k), { throwIfNoEntry: false })?.mtimeMs ?? 0
      for (const old of versions().sort((a, b) => used(b) - used(a)).slice(KEEP)) rmSync(at(old), { force: true })
    },
  }
}
