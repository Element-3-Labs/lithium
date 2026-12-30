// The checks before a commit, for what changed since this checkout left main (committed or not):
// `pnpm check`. Rust's only when Rust changed, each package's only when it or one it uses did. What
// passed once isn't run again on the same code, in any worktree. `--all`: everything, whatever changed.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SERVER, branchPoint, cache, heavy, repo, sourceKey, spentLine, timed } from './build-cache.mjs'

const RUST = [...SERVER, '.config']

/** Which checks these files need: `rust`, `scripts`, and the packages (their folders; `all`: every one). */
export function needs(changed) {
  const has = (re) => changed.some((file) => re.test(file))
  const packages = new Set(changed.flatMap((file) => /^(?:apps|packages)\/[^/]+(?=\/)/.exec(file)?.[0] ?? []))
  // Files a package reads outside its folder (as lithium-ci's filters have them).
  if (has(/^apps\/site\/|^CHANGELOG\.md$/)) packages.add('apps/web')
  if (has(/^packages\/api-client\/openapi\.json$|^crates\/lithium-server\/src\/(config|auth|mcp)\.rs$/)) packages.add('apps/site')
  return {
    rust: has(/^(crates\/|\.cargo\/|\.config\/|Cargo\.(toml|lock)$|rust-toolchain\.toml$)/),
    scripts: has(/^scripts\//),
    packages: has(/^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|patches\/.*)$/) ? 'all' : [...packages].sort(),
  }
}

function changedFiles() {
  const list = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean)
  const from = branchPoint(repo)
  return [...list('diff', '-z', '--name-only', '--no-renames', from), ...list('ls-files', '-z', '--others', '--exclude-standard')]
}

const run = (command, ...args) => {
  console.log(`\n$ ${[command, ...args].join(' ')}`)
  const { status, error } = spawnSync(command, args, { cwd: repo, stdio: 'inherit' })
  if (error) console.error(error.message)
  return status === 0
}

/** Runs `checks` unless they passed on this very code already. */
async function once(name, key, checks) {
  const mark = join(cache, 'passed', `${name}-${key()}`)
  if (existsSync(mark)) {
    console.log(`✓ ${name}: passed already on this code`)
    return true
  }
  return heavy(`the ${name} checks`, async () => {
    // Another worktree may have just passed them.
    if (existsSync(mark)) return true
    if (!(await checks())) return false
    // Not marked when the code was edited meanwhile: what passed isn't what's there.
    if (mark.endsWith(key())) {
      mkdirSync(join(cache, 'passed'), { recursive: true })
      writeFileSync(mark, '')
    }
    return true
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = process.argv.includes('--all')
  const need = all ? { rust: true, scripts: true, packages: 'all' } : needs(changedFiles())
  if (!need.rust && !need.scripts && !need.packages.length) console.log('Nothing to check: only docs changed, or nothing.')
  const version = () => execFileSync('rustc', ['-vV'], { cwd: repo, encoding: 'utf8' })
  let passed = true
  if (need.packages.length) {
    const filters = need.packages === 'all' ? ['-r'] : need.packages.flatMap((dir) => ['--filter', `...{./${dir}}`])
    // Their tests read files all over the repository.
    const key = () => sourceKey(repo, ['.', ':!openspec', ':!docs'], [JSON.stringify(filters), process.version])
    // `--if-present`: the desktop apps alone have neither.
    passed = await once('packages', key, async () => (await timed('compiled', () => run('pnpm', ...filters, 'run', '--if-present', 'typecheck'))) && timed('tested', () => run('pnpm', ...filters, 'run', '--if-present', 'test')))
  }
  if (passed && need.scripts) passed = await timed('tested', () => run('node', '--test', ...readdirSync(join(repo, 'scripts')).filter((f) => f.endsWith('.test.mjs')).map((f) => `scripts/${f}`)))
  if (passed && need.rust)
    passed = await once('rust', () => sourceKey(repo, RUST, [version()]), async () =>
      // Compiled on its own first, to know what the tests themselves take.
      (await timed('compiled', () => run('cargo', 'fmt', '--check') && run('cargo', 'clippy', '--all-targets', '--', '-D', 'warnings') && run('cargo', 'nextest', 'run', '--no-run'))) && timed('tested', () => run('cargo', 'nextest', 'run')))
  console.log(passed ? '\n✓ Checks passed. The UI or the server changed? pnpm test:related' : '\n✗ Checks failed')
  console.log(spentLine())
  process.exit(passed ? 0 : 1)
}
