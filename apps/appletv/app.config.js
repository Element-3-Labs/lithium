// The app's version is Lithium's (the root Cargo.toml, which every release sets), so About and the
// issue form say which release this TV runs. The rest of the config is app.json.
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const version = readFileSync(join(__dirname, '../../Cargo.toml'), 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1]
if (!version) throw new Error('no version in the root Cargo.toml')

module.exports = ({ config }) => ({ ...config, version })
