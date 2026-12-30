// The e2e scripts GitHub can't run, on this Mac at night: the iPhone and Apple TV apps in their
// simulators, on the open release of this Mac, or main when there is none. Only an app whose code changed since its last run, whether that run
// passed or not; only while nobody uses the Mac and nothing else is building.
//   node scripts/e2e-nightly.mjs            what the LaunchAgent does, at 3:30 (or when the Mac wakes)
//   node scripts/e2e-nightly.mjs --now      without waiting for the Mac to be free
//   node scripts/e2e-nightly.mjs install    sets the LaunchAgent up (`uninstall` removes it)
// Its log: ~/.cache/lithium/nightly/log. A failure is a notification.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { homedir, loadavg, cpus } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { newestRelease } from './test-full.mjs'
import { cache, repo, sourceKey, tryLock } from './build-cache.mjs'

const LABEL = 'com.lithium.e2e-nightly'
const agent = join(homedir(), 'Library/LaunchAgents', `${LABEL}.plist`)
const dir = join(cache, 'nightly')
const log = join(dir, 'log')
// Node's own folder: Appium is installed beside it.
const PATHS = [dirname(process.execPath), join(homedir(), '.cargo/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']

const shared = ['packages', 'crates', 'patches', 'Cargo.lock', 'pnpm-lock.yaml', 'apps/web/tests/e2e/run.mjs', 'apps/web/tests/e2e/fixture.mjs', 'apps/web/tests/e2e/lib']
/** Each app: the code its scripts test, the scripts, and its simulator build. */
export const APPS = {
  iPhone: {
    code: [...shared, 'apps/ios', 'apps/web/src', 'apps/web/tests/e2e/iphone-*'],
    scripts: ['iphone-background', 'iphone-membrane', 'iphone-video-read-ahead'],
    build: [['pnpm', '--filter', 'ios', 'build']],
  },
  'Apple TV': {
    code: [...shared, 'apps/appletv', 'apps/web/tests/e2e/appletv*'],
    scripts: ['appletv', 'appletv-parity', 'appletv-read-ahead', 'appletv-steady'],
    // As lithium-tv-apps.yml builds it.
    build: [
      ['pnpm', '--filter', 'appletv', 'prebuild'],
      ['xcodebuild', '-workspace', 'apps/appletv/ios/Lithium.xcworkspace', '-scheme', 'Lithium', '-configuration', 'Release', '-sdk', 'appletvsimulator', '-destination', 'generic/platform=tvOS Simulator', '-derivedDataPath', 'apps/appletv/ios/build/dd', '-quiet', 'CODE_SIGN_IDENTITY=-', 'CODE_SIGN_STYLE=Manual', 'DEVELOPMENT_TEAM=', 'build'],
    ],
  },
}

/** The apps whose code isn't the one last run. */
export const due = (apps, keyOf, lastOf) => Object.keys(apps).filter((name) => keyOf(name) !== lastOf(name))

/** Whether the Mac is free: nobody at it for 10 minutes, and no build, test or load. */
function free() {
  const idle = Number(execFileSync('ioreg', ['-c', 'IOHIDSystem', '-d', '4', '-r'], { encoding: 'utf8' }).match(/"HIDIdleTime" = (\d+)/)?.[1] ?? 0) / 1e9
  const busy = spawnSync('pgrep', ['-x', 'rustc|xcodebuild|cargo-nextest|swift-frontend']).status === 0
  return idle > 600 && !busy && loadavg()[0] < cpus().length / 2
}

function install() {
  mkdirSync(dirname(agent), { recursive: true })
  // The main checkout's copy of this file, whatever worktree installs it.
  const main = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: repo, encoding: 'utf8' }).match(/^worktree (.+)$/m)[1]
  const xml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const args = [process.execPath, '--disable-warning=ExperimentalWarning', join(main, 'scripts/e2e-nightly.mjs')]
  mkdirSync(dir, { recursive: true })
  writeFileSync(agent, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array>${args.map((a) => `<string>${xml(a)}</string>`).join('')}</array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(PATHS.join(':'))}</string></dict>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>30</integer></dict>
  <key>ProcessType</key><string>Background</string>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`)
  uninstallAgent()
  execFileSync('launchctl', ['bootstrap', `gui/${process.getuid()}`, agent])
  console.log(`Every night at 3:30: ${agent}\nIts log: ${log}`)
}
const uninstallAgent = () => spawnSync('launchctl', ['bootout', `gui/${process.getuid()}/${LABEL}`], { stdio: 'ignore' })

async function nightly(now) {
  mkdirSync(dir, { recursive: true })
  // Kept from growing for ever.
  if ((statSync(log, { throwIfNoEntry: false })?.size ?? 0) > 5_000_000) truncateSync(log)
  console.log(`\n== ${new Date().toLocaleString()}`)
  const release = tryLock('nightly')
  if (!release) return console.log('A run is under way already.')

  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' })
  const tree = join(git('worktree', 'list', '--porcelain').match(/^worktree (.+)$/m)[1], '.claude/worktrees/e2e-nightly')
  const branch = newestRelease(git('for-each-ref', '--format=%(refname:short)', 'refs/heads/release/').split('\n')) ?? 'main'
  console.log(`On ${branch}, ${git('rev-parse', '--short', branch).trim()}`)
  if (existsSync(tree)) execFileSync('git', ['checkout', '--quiet', '--force', '--detach', branch], { cwd: tree, stdio: 'inherit' })
  else git('worktree', 'add', '--detach', tree, branch)

  const last = (name) => join(dir, `last-${name.replace(/\W/g, '-')}`)
  const keys = Object.fromEntries(Object.entries(APPS).map(([name, app]) => [name, sourceKey(tree, app.code)]))
  const names = due(APPS, (name) => keys[name], (name) => (existsSync(last(name)) ? readFileSync(last(name), 'utf8') : ''))
  if (!names.length) return console.log('Nothing changed since the last run.')

  const until = Date.now() + 2 * 3600_000
  while (!now && !free()) {
    if (Date.now() > until) return console.log('The Mac was in use for 2 hours: tomorrow, then.')
    await new Promise((ok) => setTimeout(ok, 60_000))
  }

  const main = dirname(dirname(dirname(tree)))
  const env = join(main, 'apps/web/.env.local')
  if (existsSync(env)) writeFileSync(join(tree, 'apps/web/.env.local'), readFileSync(env))
  const run = (cwd, command, ...args) => {
    console.log(`$ ${[command, ...args].join(' ')}`)
    return spawnSync('nice', ['-n', '10', command, ...args], { cwd, stdio: 'inherit' }).status === 0
  }
  const failed = []
  if (!run(tree, 'pnpm', 'install', '--frozen-lockfile', '--prefer-offline')) failed.push('pnpm install')
  else
    for (const name of names) {
      const app = APPS[name]
      const report = join(dir, 'report.json')
      rmSync(report, { force: true })
      if (!app.build.every((step) => run(tree, ...step))) failed.push(`the ${name} build`)
      else {
        const passed = run(join(tree, 'apps/web'), process.execPath, 'tests/e2e/run.mjs', `--report=${report}`, ...app.scripts)
        const results = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : []
        // One skipped here (no simulator, no Appium) was to be run: nothing else runs it.
        const not = results.filter((r) => r.result !== 'passed').map((r) => r.name)
        if (not.length || !passed) failed.push(...(not.length ? not : [`the ${name} scripts`]))
      }
      writeFileSync(last(name), keys[name])
    }
  release()
  if (!failed.length) return console.log('All passed.')
  console.log(`Failed: ${failed.join(', ')}`)
  spawnSync('osascript', ['-e', 'on run argv', '-e', 'display notification (item 1 of argv) with title "Lithium: nightly e2e failed"', '-e', 'end run', failed.join(', ')])
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const what = process.argv[2]
  if (what === 'install') install()
  else if (what === 'uninstall') {
    uninstallAgent()
    rmSync(agent, { force: true })
  } else {
    await nightly(what === '--now')
    process.exit(0)
  }
}
