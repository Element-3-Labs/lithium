import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'build-cache-'))
process.env.LITHIUM_CACHE = join(dir, 'cache')
const { branchPoint, cached, prune, sourceKey, tryLock, withLock } = await import('./build-cache.mjs')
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
})
