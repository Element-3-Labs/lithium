// Builds shared by every worktree of this Mac: each distinct source is built once, kept in
// ~/.cache/lithium/builds (LITHIUM_CACHE moves ~/.cache/lithium) under a key made from the files it
// is built from (uncommitted and untracked ones too), so an old build is never taken for a new one.
// `node scripts/build-cache.mjs server|ui|ui-no-tmdb` prints where the build is, made if needed.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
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

/** Where this checkout's work starts: the last commit it shares with main or a release, here or on GitHub, whichever is nearest (other people's commits aren't its own). */
export function branchPoint(root) {
  const git = (...args) => {
    try {
      return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return null
    }
  }
  // On main or a release itself, what isn't pushed yet is its work.
  const own = `refs/heads/${git('branch', '--show-current')}`
  const mains = (git('for-each-ref', '--format=%(refname)', 'refs/heads/main', 'refs/heads/release', 'refs/remotes/origin/main', 'refs/remotes/origin/release') ?? '').split('\n').filter((ref) => ref && ref !== own)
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
export async function withLock(name, work) {
  let release = tryLock(name)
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

/** A job that waited this long goes before any shorter one. */
export const PATIENCE = 10 * 60_000

/** Who goes first: those that waited past PATIENCE, the oldest first, then the shortest. */
export function inLine(jobs, now = Date.now()) {
  const late = (job) => now - job.arrived > PATIENCE
  return [...jobs].sort((a, b) => late(b) - late(a) || (late(a) ? 0 : a.expected - b.expected) || a.arrived - b.arrived || (a.id < b.id ? -1 : 1))
}

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}
const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}
/** Written whole or not at all: other processes read it meanwhile. */
function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.${process.pid}`, JSON.stringify(value))
  renameSync(`${path}.${process.pid}`, path)
}

/** The jobs waiting in `dir`; the files of processes that are gone are deleted. */
function waitingIn(dir) {
  const files = readdirSync(dir)
  // What writeJson left when it was killed before its rename.
  for (const f of files) {
    const pid = /\.json\.(\d+)$/.exec(f)?.[1]
    if (pid && !alive(Number(pid))) rmSync(join(dir, f), { force: true })
  }
  return files.filter((f) => f.endsWith('.json')).flatMap((f) => {
    const job = readJson(join(dir, f))
    if (job && alive(job.pid)) return [job]
    if (job) rmSync(join(dir, f), { force: true })
    return []
  })
}

let asked = 0
/**
 * Waits in the line `queue` for one of `places` (locks), then returns `{ place, release }`; null once
 * `stopped()`. `what`: said to those who wait; `expected`: how long it should take, in seconds.
 * `alone()`: whether, for now, only one place may be used.
 */
export async function takePlace(queue, places, { what, expected, stopped = () => false, alone = () => false }) {
  const dir = join(cache, 'queue', queue)
  const id = `${process.pid}-${++asked}`
  const mine = join(dir, `${id}.json`)
  const holder = (place) => join(cache, 'locks', `${place}.json`)
  writeJson(mine, { id, pid: process.pid, arrived: Date.now(), expected, what })
  const take = () => {
    const free = places.flatMap((place) => {
      const release = tryLock(place)
      return release ? [{ place, release }] : []
    })
    const taken = alone() && free.length < places.length ? undefined : free[0]
    for (const other of free) if (other !== taken) other.release()
    return taken
  }
  try {
    for (let said = false; !stopped(); ) {
      const taken = inLine(waitingIn(dir))[0]?.id === id && take()
      if (taken) {
        writeJson(holder(taken.place), { pid: process.pid, since: Date.now(), what })
        return { place: taken.place, release: () => (rmSync(holder(taken.place), { force: true }), taken.release()) }
      }
      const holders = places.map((place) => readJson(holder(place))).filter((h) => h && alive(h.pid))
      // Nobody holds a place: whoever is first in line is about to take it.
      if (!said && holders.length) {
        console.error(`• waiting for its turn: ${what}, behind: ${holders.map((h) => `${h.what} (for ${duration((Date.now() - h.since) / 1000)})`).join(', ')}`)
        said = true
      }
      await new Promise((ok) => setTimeout(ok, 500))
    }
    return null
  } finally {
    rmSync(mine, { force: true })
  }
}

/** Where this process's time went, in seconds: what a run says at its end. */
export const spent = { waited: 0, compiled: 0, tested: 0 }
export async function timed(part, work) {
  const start = Date.now()
  try {
    return await work()
  } finally {
    spent[part] += (Date.now() - start) / 1000
  }
}
const duration = (seconds) => (seconds < 60 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`)
export const spentLine = () => Object.entries(spent).map(([part, seconds]) => `${part} ${duration(seconds)}`).join(', ')

/** One heavy job (a build, a whole test suite) at a time on this Mac, the shortest first. Never taken twice by one process. `what` names it: its last time says how long to expect. */
export async function heavy(what, work) {
  const times = join(cache, 'times', `${what.replace(/\W+/g, '-')}.json`)
  // Never run: neither first nor last.
  const { release } = await timed('waited', () => takePlace('heavy', ['heavy'], { what, expected: readJson(times)?.seconds ?? 300 }))
  const start = Date.now()
  try {
    const result = await work()
    writeJson(times, { seconds: (Date.now() - start) / 1000 })
    return result
  } finally {
    release()
  }
}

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
  return find() ?? heavy(`the ${kind} build`, async () => {
    for (let tries = 0; tries < 3; tries++) {
      const kept = find()
      if (kept) return kept
      const before = key()
      const aside = join(builds, `.making-${kind}-${process.pid}`)
      rmSync(aside, { recursive: true, force: true })
      try {
        await timed('compiled', () => make(aside))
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
