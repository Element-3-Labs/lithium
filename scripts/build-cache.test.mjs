import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'build-cache-'))
process.env.LITHIUM_CACHE = join(dir, 'cache')
const { PATIENCE, branchPoint, cached, inLine, prune, sourceKey, takePlace, tryLock, withLock } = await import('./build-cache.mjs')
after(() => rmSync(dir, { recursive: true, force: true }))

const repo = join(dir, 'repo')
mkdirSync(join(repo, 'src'), { recursive: true })
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo })
git('init', '-q')
writeFileSync(join(repo, '.gitignore'), 'ignored\n')
writeFileSync(join(repo, 'src/a'), 'one')
writeFileSync(join(repo, 'other'), 'x')
git('add', '.')
git('commit', '-qm', 'first')
const key = () => sourceKey(repo, ['src'])

test('the key follows what the files hold: edited, untracked and deleted ones, not ignored or outside ones', () => {
  const first = key()
  writeFileSync(join(repo, 'other'), 'y')
  writeFileSync(join(repo, 'src/ignored'), 'z')
  assert.equal(key(), first)
  writeFileSync(join(repo, 'src/a'), 'two')
  const edited = key()
  assert.notEqual(edited, first)
  writeFileSync(join(repo, 'src/new'), '')
  assert.notEqual(key(), edited)
  rmSync(join(repo, 'src/new'))
  assert.equal(key(), edited)
  writeFileSync(join(repo, 'src/a'), 'one')
  assert.equal(key(), first)
  assert.notEqual(sourceKey(repo, ['src'], ['rustc 2']), first)
  rmSync(join(repo, 'src/a'))
  assert.notEqual(key(), first)
  writeFileSync(join(repo, 'src/a'), 'one')
})

test('a source is built once, even asked for twice at once, and again once it changed', async () => {
  let made = 0
  const make = async (to) => {
    made++
    await new Promise((ok) => setTimeout(ok, 50))
    writeFileSync(to, readFileSync(join(repo, 'src/a')))
  }
  const [one, two] = await Promise.all([cached('t', key, make), cached('t', key, make)])
  assert.equal(one, two)
  assert.equal(made, 1)
  writeFileSync(join(repo, 'src/a'), 'changed')
  assert.equal(readFileSync(await cached('t', key, make), 'utf8'), 'changed')
  assert.equal(made, 2)
})

test('a source edited while it is built is built again; a failed build leaves nothing', async () => {
  let made = 0
  const at = await cached('edited', key, (to) => {
    writeFileSync(to, readFileSync(join(repo, 'src/a')))
    if (!made++) writeFileSync(join(repo, 'src/a'), 'edited meanwhile')
  })
  assert.equal(made, 2)
  assert.equal(readFileSync(at, 'utf8'), 'edited meanwhile')
  await assert.rejects(cached('failed', key, (to) => {
    writeFileSync(to, 'half')
    throw new Error('no')
  }))
  assert.deepEqual(readdirSync(join(process.env.LITHIUM_CACHE, 'builds')).filter((n) => /failed|making/.test(n)), [])
})

test('a lock is held by one, and let go when its process is killed', async () => {
  const release = tryLock('l')
  assert.equal(tryLock('l'), null)
  release()
  const url = new URL('./build-cache.mjs', import.meta.url).href
  const child = spawn(process.execPath, ['--input-type=module', '-e', `import { tryLock } from '${url}'; globalThis.held = tryLock('l'); console.log('held'); setInterval(() => {}, 1000)`], { env: process.env, stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((ok) => child.stdout.once('data', ok))
  assert.equal(tryLock('l'), null)
  child.kill('SIGKILL')
  assert.equal(await withLock('l', () => 'mine'), 'mine')
})

test('old builds of the kind go, the last used and the recent ones stay', () => {
  const builds = join(dir, 'prune')
  mkdirSync(builds)
  const name = (kind, n) => join(builds, `${kind}-${String(n).padStart(20, '0')}`)
  for (const n of [1, 2, 3, 4]) {
    writeFileSync(name('ui', n), '')
    const used = new Date(Date.now() - n * 20 * 3600_000)
    utimesSync(name('ui', n), used, used)
  }
  writeFileSync(name('ui-no-tmdb', 1), '')
  utimesSync(name('ui-no-tmdb', 1), 0, 0)
  prune(builds, 'ui', 2)
  assert.deepEqual([1, 2, 3, 4].map((n) => existsSync(name('ui', n))), [true, true, false, false])
  assert.ok(existsSync(name('ui-no-tmdb', 1)))
})

test('a branch starts at the nearest main, and on main at what is pushed', () => {
  const root = join(dir, 'branches')
  mkdirSync(root)
  const at = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root, encoding: 'utf8' }).trim()
  const commit = (name) => (at('commit', '-q', '--allow-empty', '-m', name), at('rev-parse', 'HEAD'))
  at('init', '-q', '-b', 'main')
  const pushed = commit('pushed')
  at('update-ref', 'refs/remotes/origin/main', pushed)
  const local = commit('merged by another session, not pushed')
  assert.equal(branchPoint(root), pushed)
  at('checkout', '-q', '-b', 'mine')
  commit('mine')
  assert.equal(branchPoint(root), local)
  // A local main left behind.
  at('update-ref', 'refs/remotes/origin/main', local)
  at('branch', '-f', 'main', pushed)
  assert.equal(branchPoint(root), local)
  // From a release: what the release already has isn't this branch's work.
  at('checkout', '-qb', 'release/1.0.0')
  at('commit', '-q', '--allow-empty', '-m', 'in the release')
  const released = at('rev-parse', 'HEAD')
  assert.equal(branchPoint(root), local)
  at('checkout', '-qb', 'feature/b')
  at('commit', '-q', '--allow-empty', '-m', 'mine too')
  assert.equal(branchPoint(root), released)
})

test('the shortest goes first, but one that waited long enough goes before it', () => {
  const now = Date.now()
  const job = (id, expected, waited) => ({ id, expected, arrived: now - waited })
  const order = (...jobs) => inLine(jobs, now).map((j) => j.id)
  assert.deepEqual(order(job('long', 1500, 5000), job('short', 30, 0)), ['short', 'long'])
  assert.deepEqual(order(job('short', 30, 0), job('later', 1500, PATIENCE + 1), job('long', 1600, PATIENCE + 5)), ['long', 'later', 'short'])
  assert.deepEqual(order(job('second', 30, 1), job('first', 30, 2)), ['first', 'second'])
})

test('a short job passes a long one that came first; one killed while it waits blocks nobody, one stopped leaves', async () => {
  const held = await takePlace('q', ['q-1'], { what: 'holder', expected: 1 })
  const url = new URL('./build-cache.mjs', import.meta.url).href
  const killed = spawn(process.execPath, ['--input-type=module', '-e', `import { takePlace } from '${url}'; console.log('waits'); await takePlace('q', ['q-1'], { what: 'killed', expected: 0 })`], { env: process.env, stdio: ['ignore', 'pipe', 'ignore'] })
  await new Promise((ok) => killed.stdout.once('data', ok))
  while (!readdirSync(join(process.env.LITHIUM_CACHE, 'queue/q')).some((f) => f.startsWith(`${killed.pid}-`))) await new Promise((ok) => setTimeout(ok, 20))
  killed.kill('SIGKILL')
  await new Promise((ok) => killed.once('exit', ok))
  // Killed in the middle of writing its file.
  writeFileSync(join(process.env.LITHIUM_CACHE, 'queue/q', `${killed.pid}-1.json.${killed.pid}`), '')
  const order = []
  const job = async (what, expected) => {
    const { release } = await takePlace('q', ['q-1'], { what, expected })
    order.push(what)
    release()
  }
  const all = [job('long', 1500), job('short', 30)]
  let stop = false
  const stopped = takePlace('q', ['q-1'], { what: 'stopped', expected: 1, stopped: () => stop })
  stop = true
  assert.equal(await stopped, null)
  held.release()
  await Promise.all(all)
  assert.deepEqual(order, ['short', 'long'])
  assert.deepEqual(readdirSync(join(process.env.LITHIUM_CACHE, 'queue/q')), [])
})

test('short of memory, a place is taken only when every other is free', async () => {
  const places = ['m-1', 'm-2']
  const first = await takePlace('m', places, { what: 'first', expected: 1 })
  let stop = false
  setTimeout(() => (stop = true), 100)
  assert.equal(await takePlace('m', places, { what: 'second', expected: 1, alone: () => true, stopped: () => stop }), null)
  const second = await takePlace('m', places, { what: 'second', expected: 1 })
  assert.equal(second.place, 'm-2')
  first.release()
  second.release()
  const alone = await takePlace('m', places, { what: 'alone', expected: 1, alone: () => true })
  assert.equal(alone.place, 'm-1')
  alone.release()
})
