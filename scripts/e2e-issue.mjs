// After a periodic e2e run on main or a release (lithium-e2e-periodic.yml): one issue for the branch, "e2e failing
// on main", says what fails. Opened or updated on a failure, closed once everything passes.
// Usage: node scripts/e2e-issue.mjs <the folder of the shards' results>
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const title = (branch) => `e2e failing on ${branch}`

/** The issue's text, or null when all passed. `outcome`: the shards' own, 'success' or not. */
export function body(results, { outcome, since, sha, repository, run, branch }) {
  const failed = results.filter((r) => r.result === 'failed')
  if (!failed.length && outcome === 'success') return null
  const at = `https://github.com/${repository}`
  const range = since ? `[${since.slice(0, 9)}…${sha.slice(0, 9)}](${at}/compare/${since}...${sha})` : `[${sha.slice(0, 9)}](${at}/commit/${sha})`
  // A log line can't close the block it's in.
  const log = (r) => `\n\n\`\`\`\n${(r.tail ?? '').replaceAll('```', "'''")}\n\`\`\``
  const part = (title, list) => (list.length ? [`### ${title}`, ...list.map((r) => `**${r.name}**${log(r)}`)] : [])
  return [
    `[The last run on ${branch}](${at}/actions/runs/${run}), changes tested: ${range}.`,
    ...part('Broken (failed twice)', failed.filter((r) => !r.unsteady)),
    ...part('Unsteady (passed the second time)', failed.filter((r) => r.unsteady)),
    ...(failed.length ? [`Run them here: \`pnpm test:related ${failed.map((r) => r.name).join(' ')}\``] : ['The run stopped before its scripts gave a result: see its log.']),
  ].join('\n\n').slice(0, 60_000)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2]
  const results = (existsSync(dir) ? readdirSync(dir, { recursive: true }) : []).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')))
  const { SINCE: since, OUTCOME: outcome, GITHUB_SHA: sha, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: run, GITHUB_REF_NAME: branch } = process.env
  const text = body(results, { outcome, since, sha, repository, run, branch })
  const gh = (...args) => execFileSync('gh', [...args, '--repo', repository], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
  const open = JSON.parse(gh('issue', 'list', '--state', 'open', '--author', 'app/github-actions', '--search', `"${title(branch)}" in:title`, '--json', 'number,title')).find((i) => i.title === title(branch))
  if (text && open) gh('issue', 'edit', String(open.number), '--body', text)
  else if (text) gh('issue', 'create', '--title', title(branch), '--body', text)
  else if (open) gh('issue', 'close', String(open.number), '--comment', `Every script passes on ${sha.slice(0, 9)}.`)
  console.log(text ?? 'Every script passes.')
}
