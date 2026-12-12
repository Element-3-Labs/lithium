// Sets the app's version to Lithium's (the root Cargo.toml, which every release sets) and its build
// number to the commit count, which grows with every commit: App Store Connect refuses a build
// number it has seen. Run by `pnpm sync`, before Xcode builds or archives.
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../../', import.meta.url)
const version = readFileSync(new URL('Cargo.toml', root), 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1]
if (!version) throw new Error('no version in the root Cargo.toml')
const build = execSync('git rev-list --count HEAD', { cwd: root }).toString().trim()
const project = new URL('ios/App/App.xcodeproj/project.pbxproj', import.meta.url)
const text = readFileSync(project, 'utf8')
  .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`)
  .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`)
writeFileSync(project, text)
console.log(`iOS app: version ${version}, build ${build}`)
