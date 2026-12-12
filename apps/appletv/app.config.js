// The app's version is Lithium's (the root Cargo.toml, which every release sets), so About and the
// issue form say which release this TV runs. The rest of the config is app.json.
const { execSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const version = readFileSync(join(__dirname, '../../Cargo.toml'), 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1]
if (!version) throw new Error('no version in the root Cargo.toml')

// The commit and build time About shows, as the web's build passes them (vite.config.ts).
let commit = process.env.GITHUB_SHA?.slice(0, 7)
try {
  commit ??= execSync('git rev-parse --short HEAD', { cwd: __dirname }).toString().trim()
} catch {
  commit = 'unknown'
}

// The build number grows with every commit: App Store Connect refuses one it has seen.
let buildNumber = '1'
try {
  buildNumber = execSync('git rev-list --count HEAD', { cwd: __dirname }).toString().trim()
} catch {}

module.exports = ({ config }) => ({
  ...config,
  version,
  ios: { ...config.ios, buildNumber },
  extra: { ...config.extra, commit, built: new Date().toISOString() },
})
