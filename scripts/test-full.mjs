// The full run of what's on main, on GitHub, so that no work on this Mac waits for it or slows down:
// every e2e script (lithium-e2e-periodic, which also runs by itself every 6 hours) and every other test
// (lithium-ci, at each push). Neither runs twice on the same code.
//   pnpm test:full            starts the e2e run now; it stops at once when the code was tested already
//   pnpm test:full --status   the last runs on main, and what fails
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { TITLE } from './e2e-issue.mjs'

const E2E = 'lithium-e2e-periodic.yml'

/** A run in one line. */
export const describe = (name, run) => (run ? `${name}: ${run.status === 'completed' ? run.conclusion : run.status.replace('_', ' ')}, ${run.headSha.slice(0, 9)}, ${run.createdAt}\n  ${run.url}` : `${name}: no run yet`)

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const gh = (...args) => execFileSync('gh', args, { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    if (process.argv.includes('--status')) {
      for (const [name, file] of [['e2e', E2E], ['other tests', 'lithium-ci.yml']])
        console.log(describe(name, JSON.parse(gh('run', 'list', '--workflow', file, '--branch', 'main', '--limit', '1', '--json', 'status,conclusion,headSha,createdAt,url'))[0]))
      const issue = JSON.parse(gh('issue', 'list', '--state', 'open', '--search', `"${TITLE}" in:title`, '--json', 'title,url')).find((i) => i.title === TITLE)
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
