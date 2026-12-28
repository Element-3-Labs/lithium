// Builds shared by every worktree of this Mac: each distinct source is built once, kept in
// ~/.cache/lithium/builds (LITHIUM_CACHE moves ~/.cache/lithium) under a key made from the files it
// is built from (uncommitted and untracked ones too), so an old build is never taken for a new one.
// `node scripts/build-cache.mjs server|ui|ui-no-tmdb` prints where the build is, made if needed.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

export const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const cache = process.env.LITHIUM_CACHE ?? join(homedir(), '.cache/lithium')
/** Builds of each kind kept, newest used first. */
const KEEP = 5

/** What the server is built from. */
export const SERVER = ['crates', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', '.cargo']
/** What the web UI is built from; its tests aren't in it. */
export const UI = ['apps/web', 'packages', 'patches', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'Cargo.toml', ':!apps/web/tests', ':!**/*.test.ts', ':!**/*.test.tsx', ':!**/*.md']

/** A hash of the files under `paths` (git pathspecs) as they are now, ignored files left out, and of `extra`. */
export function sourceKey(root, paths, extra = []) {
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...paths], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const hash = createHash('sha256')
  const add = (part) => hash.update(`${Buffer.byteLength(part)}:`).update(part)
  for (const file of [...new Set(listed.split('\0'))].filter(Boolean).sort()) {
    const path = join(root, file)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    // Deleted, but not in git yet; or a submodule's folder.
    if (!stat || stat.isDirectory()) continue
    add(file)
    add(stat.isSymbolicLink() ? readlinkSync(path) : readFileSync(path))
  }
  for (const value of extra) add(String(value))
  return hash.digest('hex').slice(0, 20)
}

/** Where this checkout's work starts: the last commit it shares with main, here or on GitHub, whichever is nearer (other people's commits aren't its own). */
export function branchPoint(root) {
  const git = (...args) => {
    try {
      return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return null
    }
  }
  // On main itself, what isn't pushed yet is its work.
  const mains = git('branch', '--show-current') === 'main' ? ['origin/main'] : ['origin/main', 'main']
  const points = mains.map((ref) => git('merge-base', ref, 'HEAD')).filter(Boolean)
  if (!points.length) throw new Error('no main branch to compare with')
  return points.reduce((a, b) => (git('merge-base', '--is-ancestor', a, b) === null ? a : b))
}

/** Takes the lock `name` if it's free: returns what lets go of it, or null. Let go by itself when this process ends, however it ends. */
export function tryLock(name) {
  mkdirSync(join(cache, 'locks'), { recursive: true })
  const db = new DatabaseSync(join(cache, 'locks', `${name}.db`))
  try {
    db.exec('PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE')
    return () => db.close()
  } catch (e) {
    db.close()
    if (/locked|busy/i.test(e.message)) return null
    throw e
  }
}

/** Waits for the lock `name`, then runs `work` with it. */
export async function withLock(name, work, { waiting } = {}) {
  let release = tryLock(name)
  if (!release) waiting?.()
  while (!release) {
    await new Promise((ok) => setTimeout(ok, 500))
    release = tryLock(name)
  }
  try {
    return await work()
  } finally {
    release()
  }
}

/** One heavy job (a build, a whole test suite) at a time on this Mac. Never taken twice by one process. */
export const heavy = (work) => withLock('heavy', work, { waiting: () => console.error('• waiting for another build or test run on this Mac') })

/**
 * The build `kind` of the source `key()` names: the one kept, or `make(to)`'s, written aside then
 * moved into place. A source edited while it was built is built again.
 */
export async function cached(kind, key, make) {
  const builds = join(cache, 'builds')
  mkdirSync(builds, { recursive: true })
  const find = () => {
    const at = join(builds, `${kind}-${key()}`)
    if (!existsSync(at)) return null
    utimesSync(at, new Date(), new Date())
    return at
  }
  return find() ?? heavy(async () => {
    for (let tries = 0; tries < 3; tries++) {
      const kept = find()
      if (kept) return kept
      const before = key()
      const aside = join(builds, `.making-${kind}-${process.pid}`)
      rmSync(aside, { recursive: true, force: true })
      try {
        await make(aside)
        if (key() !== before) continue
        const at = join(builds, `${kind}-${before}`)
        renameSync(aside, at)
        prune(builds, kind)
        return at
      } finally {
        rmSync(aside, { recursive: true, force: true })
      }
    }
    throw new Error(`the source of the ${kind} build kept changing while it was built`)
  })
}

/** Deletes a kind's builds past the last `KEEP` used, never one used in the last day (a run may still be on it). */
export function prune(builds, kind, keep = KEEP) {
  const old = readdirSync(builds)
    .filter((name) => name.startsWith(`${kind}-`) && /^[0-9a-f]{20}$/.test(name.slice(kind.length + 1)))
    .map((name) => ({ path: join(builds, name), used: statSync(join(builds, name)).mtimeMs }))
    .sort((a, b) => b.used - a.used)
    .slice(keep)
  for (const { path, used } of old) if (Date.now() - used > 24 * 3600_000) rmSync(path, { recursive: true, force: true })
}

/** The release server built from this checkout. */
export function server() {
  const rustc = execFileSync('rustc', ['-vV'], { cwd: repo, encoding: 'utf8' })
  return cached('server', () => sourceKey(repo, SERVER, [rustc, process.env.RUSTFLAGS ?? '']), (to) => {
    console.error('• building the server (release)')
    execFileSync('cargo', ['build', '--release', '-p', 'lithium-server'], { cwd: repo, stdio: ['ignore', 'inherit', 'inherit'] })
    // On APFS a clone: no copy, no disk used.
    copyFileSync(join(repo, 'target/release/lithium-server'), to, constants.COPYFILE_FICLONE)
  })
}

/** The web UI built from this checkout; `tmdb: false`: without Lithium's TMDB key (an empty VITE_TMDB_KEY wins over .env.local). */
export function ui({ tmdb = true } = {}) {
  const env = tmdb ? process.env : { ...process.env, VITE_TMDB_KEY: '' }
  const web = join(repo, 'apps/web')
  const key = () => {
    const files = ['.env', '.env.local', '.env.production', '.env.production.local'].map((f) => join(web, f))
    const settings = Object.entries(env).filter(([name]) => name.startsWith('VITE_')).sort()
    return sourceKey(repo, UI, [...files.map((f) => (existsSync(f) ? readFileSync(f, 'utf8') : '')), JSON.stringify(settings)])
  }
  return cached(tmdb ? 'ui' : 'ui-no-tmdb', key, (to) => {
    console.error(`• building the web UI${tmdb ? '' : ' without a TMDB key'}`)
    execFileSync('pnpm', ['exec', 'vite', 'build', '--outDir', to, '--emptyOutDir'], { cwd: web, stdio: ['ignore', 'ignore', 'inherit'], env })
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const make = { server, ui, 'ui-no-tmdb': () => ui({ tmdb: false }) }[process.argv[2]]
  if (!make) {
    console.error('Usage: node scripts/build-cache.mjs server|ui|ui-no-tmdb')
    process.exit(2)
  }
  console.log(await make())
}
