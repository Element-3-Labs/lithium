// The part of run.mjs a person starts: picks the scripts, has the server and the web UI built (once
// for each source), and runs each script in a process and a slot of its own, a few at a time.
import { fork } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { cache, repo, server, tryLock, ui } from '../../../../../scripts/build-cache.mjs'
import { tmdbKey } from '../fixture.mjs'
import { codeFiles, keyOf, passedScripts } from './passed.mjs'
import { affectedHere, allScripts, named, picker, shard } from './select.mjs'

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** Scripts at once on this Mac, all worktrees together. */
const SLOTS = 3
/** The slots' folders. Not under ~/.cache: the scripts choose folders in Lithium's own browser, which skips names that start with a dot. */
const caches = join(homedir(), 'Library/Caches')
const homes = join(existsSync(caches) ? caches : tmpdir(), 'lithium-e2e')
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms))

function options(argv) {
  // `--affected` takes a value or none: parseArgs wants to know which.
  const args = argv.map((a) => (a === '--affected' ? '--affected=' : a))
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { affected: { type: 'string' }, list: { type: 'boolean' }, all: { type: 'boolean' }, force: { type: 'boolean' }, jobs: { type: 'string' }, shard: { type: 'string' }, retry: { type: 'boolean' }, report: { type: 'string' } } })
  const jobs = Number(values.jobs ?? (process.env.E2E_HOME ? 1 : SLOTS))
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error('--jobs takes a number, 1 or more')
  if (process.env.E2E_HOME && jobs > 1) throw new Error('E2E_HOME holds one script at a time: leave it out to run several')
  const part = values.shard?.match(/^(\d+)\/(\d+)$/)
  if (values.shard && !(part && Number(part[1]) < Number(part[2]))) throw new Error('--shard takes I/N, I from 0 to N-1')
  return { ...values, jobs: Math.min(jobs, SLOTS), part: part && [Number(part[1]), Number(part[2])], names: positionals }
}

/** Which scripts, and why each. */
function choose(o) {
  const all = allScripts(dir)
  let picked = new Map((o.names.length ? named(o.names, all) : all).map((name) => [name, '']))
  // Scripts asked for by name are run, whatever changed.
  if (o.affected !== undefined && !o.names.length && !o.all) {
    const found = affectedHere(repo, dir, o.affected || undefined)
    if (found.all) {
      console.log(`• every script: ${found.all} has no line in lib/areas.mjs, so any of them may need it`)
      console.log('  (on GitHub instead, once pushed: gh workflow run lithium-e2e.yml --ref <branch>)')
    } else {
      picked = found.scripts
      console.log(`• ${picked.size} of ${all.length} scripts, for ${found.changed.length} changed files since ${found.from.slice(0, 9)}`)
    }
  }
  if (!o.part) return picked
  const seconds = JSON.parse(readFileSync(join(dir, 'lib/durations.json'), 'utf8'))
  return new Map(shard([...picked.keys()], seconds, ...o.part).map((name) => [name, picked.get(name)]))
}

/** Waits for a slot no run holds: its folder, and what lets go of it. */
async function takeSlot() {
  for (let said = false; ; said = true) {
    for (let n = 1; n <= SLOTS; n++) {
      const release = tryLock(`slot-${n}`)
      if (release) return { home: join(homes, `slot-${n}`), slot: String(n), release }
    }
    if (!said) console.log('• waiting: 3 scripts already run on this Mac')
    await sleep(1000)
  }
}

/** A failed script as a GitHub annotation, readable on the run's page without signing in: its last lines, no stack. */
const annotation = (r) => {
  const escape = (t) => t.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
  return `::error title=e2e ${r.name} failed::${escape(r.tail)}`
}

/** A script's last lines, without the stack. */
function tail(r) {
  if (!r.log || !existsSync(r.log)) return r.note ?? ''
  return readFileSync(r.log, 'utf8').split('\n').filter((l) => l.trim() && !/^\s+at /.test(l)).slice(-8).join('\n').slice(-1500)
}

/**
 * The memory of what passed, or null: on GitHub, where every script asked for runs, and with a server
 * or a web build given by hand, which may not be this code's.
 */
function memory() {
  if (process.env.CI || process.env.LITHIUM_BIN || process.env.E2E_UI) return null
  // As files, so that another value runs every script again.
  const code = () => codeFiles(repo, { 'env/BROWSERS': process.env.BROWSERS ?? 'chrome', 'env/TMDB': tmdbKey() ? 'yes' : 'no' })
  const passed = passedScripts(join(cache, 'e2e-passed'), code())
  return { ...passed, unchanged: () => keyOf(code()) === passed.key }
}

/** Runs what the command line asks for; returns the exit code. */
export async function runAll(specs, usual) {
  const o = options(process.argv.slice(2))
  const picked = choose(o)
  const passed = memory()
  if (passed && !o.force) {
    const names = [...picked.keys()]
    const skipped = o.affected !== undefined && !o.names.length && !o.all ? passed.still(names, picker(repo, dir)) : passed.same(names)
    if (skipped.length) console.log(`• passed already, nothing they're about changed since (--force runs them): ${skipped.join(' ')}`)
    for (const name of skipped) picked.delete(name)
  }
  const results = []
  const finish = () => o.report && writeFileSync(o.report, `${JSON.stringify(results, null, 2)}\n`)
  if (o.list) {
    for (const [name, why] of picked) console.log(why ? `${name}  (${why})` : name)
    return 0
  }
  const spec = (name) => specs[name] ?? usual
  const todo = []
  for (const name of picked.keys()) {
    if (!spec(name).skip) todo.push(name)
    else {
      console.log(`• ${name} … skipped (${spec(name).skip})`)
      results.push({ name, result: 'skipped', note: spec(name).skip })
    }
  }
  if (!todo.length) {
    console.log('Nothing to run.')
    finish()
    return 0
  }

  const env = {
    LITHIUM_BIN: process.env.LITHIUM_BIN ?? (await server()),
    E2E_UI: process.env.E2E_UI && process.env.E2E_UI_READY ? process.env.E2E_UI : await ui(),
    ...(todo.some((name) => spec(name).keylessUi) ? { E2E_UI_NO_TMDB: await ui({ tmdb: false }) } : {}),
  }
  if (!existsSync(env.LITHIUM_BIN)) throw new Error(`no server binary at ${env.LITHIUM_BIN}`)

  const children = new Set()
  let stopping = false
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      stopping = true
      for (const child of children) child.kill('SIGTERM')
    })
  }

  const start = (name, at) =>
    new Promise((ok) => {
      const child = fork(join(dir, 'run.mjs'), [], { execArgv: ['--disable-warning=ExperimentalWarning'], env: { ...process.env, ...env, E2E_SCRIPT: name, E2E_HOME: at.home, ...(at.slot ? { E2E_HOME_SLOT: at.slot } : {}) } })
      children.add(child)
      let result
      child.on('message', (r) => (result = r))
      child.on('exit', () => {
        children.delete(child)
        const r = result ?? { name, result: 'failed', note: 'its runner stopped' }
        ok(r.result === 'failed' ? { ...r, tail: tail(r) } : r)
      })
    })

  const run = async (name) => {
    const at = process.env.E2E_HOME ? { home: process.env.E2E_HOME, release: () => {} } : await takeSlot()
    try {
      if (stopping) return
      mkdirSync(at.home, { recursive: true })
      let r = await start(name, at)
      if (r.result === 'failed' && o.retry && !stopping) {
        const again = await start(name, at)
        r = { ...r, unsteady: again.result === 'passed' }
      }
      results.push(r)
      const note = [r.note, r.unsteady && 'passed the second time'].filter(Boolean).join('; ')
      console.log(`• ${name} … ${r.result}${note ? ` (${note})` : ''}`)
      if (r.result === 'failed') console.log(process.env.GITHUB_ACTIONS ? annotation(r) : r.tail.replace(/^/gm, '    '))
    } finally {
      at.release()
    }
  }
  const together = todo.filter((name) => !spec(name).alone)
  const workers = Array.from({ length: o.jobs }, async () => {
    while (together.length && !stopping) await run(together.shift())
  })
  await Promise.all(workers)
  for (const name of todo.filter((name) => spec(name).alone)) if (!stopping) await run(name)

  finish()
  // A script that needs more than the code (a device, a simulator's build) says so with `skip`: its pass isn't this code's.
  if (passed && !stopping) {
    if (passed.unchanged()) passed.add(results.filter((r) => r.result === 'passed' && !('skip' in spec(r.name))).map((r) => r.name))
    else console.log('• the code was edited meanwhile: what passed isn\'t remembered')
  }
  const count = (r) => results.filter((x) => x.result === r).length
  console.log(`\n${count('passed')} passed, ${count('failed')} failed, ${count('skipped')} skipped`)
  const failed = results.filter((r) => r.result === 'failed').map((r) => r.name)
  if (failed.length) console.log(`Failed: ${failed.join(' ')}`)
  return stopping || failed.length ? 1 : 0
}
