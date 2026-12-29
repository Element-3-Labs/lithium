// The full run of what's on main, on GitHub, so that no work on this Mac waits for it or slows down:
// every e2e script (lithium-e2e-periodic, which also runs by itself every 6 hours) and every other test
// (lithium-ci, at each push). Neither runs twice on the same code.
//   pnpm test:full            starts the e2e run now; it stops at once when the code was tested already
//   pnpm test:full --status   the last runs on main, and what fails
import { execFile, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { TITLE } from './e2e-issue.mjs'

const E2E = 'lithium-e2e-periodic.yml'
const DAY = 24 * 3600_000
const root = fileURLToPath(new URL('..', import.meta.url))

/** What's wrong with the last full run, of `runs` (newest first), or null. `overdue`: how old it may be, in ms. */
export function warning(name, runs, { now = Date.now(), overdue = Infinity } = {}) {
  // One that was cancelled, or still goes on, says nothing.
  const last = runs.find((run) => ['success', 'failure', 'timed_out', 'startup_failure'].includes(run.conclusion))
  if (!last) return `${name} never ran to its end on main: the related tests are all there is`
  if (last.conclusion !== 'success') return `${name} fails on main, fix that first: ${last.url}`
  const age = now - Date.parse(last.createdAt)
  return age > overdue ? `${name} last ran on main ${Math.floor(age / DAY)} days ago: pnpm test:full` : null
}

async function openIssue() {
  const { stdout } = await promisify(execFile)('gh', ['issue', 'list', '--state', 'open', '--search', `"${TITLE}" in:title`, '--json', 'title,url'], { cwd: root, encoding: 'utf8', timeout: 5000 })
  return JSON.parse(stdout).find((issue) => issue.title === TITLE)
}

/** What `pnpm test:related` says first: the full runs that fail, or are more than two days old. */
export async function warnings() {
  // lithium-ci runs at each push, so it's never overdue.
  const asked = [['the e2e run', E2E, { overdue: 2 * DAY }], ['lithium-ci', 'lithium-ci.yml', {}]].map(async ([name, file, options]) => {
    try {
      const { stdout } = await promisify(execFile)('gh', ['run', 'list', '--workflow', file, '--branch', 'main', '--limit', '10', '--json', 'conclusion,createdAt,url'], { cwd: root, encoding: 'utf8', timeout: 5000 })
      return warning(name, JSON.parse(stdout), options)
    } catch {
      return `GitHub didn't say how ${name} went: pnpm test:full --status`
    }
  })
  // A run that finds the same code as the one that failed stops at once, and succeeds: only the issue still tells.
  const failing = openIssue().then((issue) => issue && `e2e scripts fail on main, fix them first: ${issue.url}`, () => null)
  return (await Promise.all([...asked, failing])).filter(Boolean)
}

/** A run in one line. */
export const describe = (name, run) => (run ? `${name}: ${run.status === 'completed' ? run.conclusion : run.status.replace('_', ' ')}, ${run.headSha.slice(0, 9)}, ${run.createdAt}\n  ${run.url}` : `${name}: no run yet`)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const gh = (...args) => execFileSync('gh', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    if (process.argv.includes('--status')) {
      for (const [name, file] of [['e2e', E2E], ['other tests', 'lithium-ci.yml']])
        console.log(describe(name, JSON.parse(gh('run', 'list', '--workflow', file, '--branch', 'main', '--limit', '1', '--json', 'status,conclusion,headSha,createdAt,url'))[0]))
      const issue = await openIssue()
      if (issue) console.log(`Failing on main: ${issue.url}`)
    } else {
      gh('workflow', 'run', E2E, '--ref', 'main')
      console.log("Started on GitHub, on main as it's pushed there: pnpm test:full --status")
    }
  } catch {
    // gh said why.
    process.exit(1)
  }
}
