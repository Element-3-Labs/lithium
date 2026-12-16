// The server's settings from a config file, environment variables and flags: one server started with each in
// turn, and the app's System page showing what it runs with. The file's port is used, the variable's wins over
// it, the flag's over both; the page says where the data folder was chosen and which file was read. A wrong
// value, an unknown name, a missing file and a port already taken stop the server with a message that names it.
// Usage: BASE_URL=<a running server> UI_DIR=<the web build> OUT_DIR=<a folder> LITHIUM_BIN=… node tests/e2e/configuration.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { PASSWORD, bin, freePort, setupOwner } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const ui = process.env.UI_DIR
const out = realpathSync(process.env.OUT_DIR ?? '.')
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}
const folder = (name) => {
  const path = join(out, name)
  mkdirSync(path, { recursive: true })
  return path
}
/** A config file's text. */
const toml = (settings) => Object.entries(settings).map(([name, value]) => `${name} = ${JSON.stringify(value)}\n`).join('')

const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('LITHIUM_')))
const children = new Set()
/** The server with these flags and variables, and nothing else set. */
function launch(flags, env = {}) {
  const child = spawn(bin, flags, { env: { ...clean, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  children.add(child)
  child.said = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => (child.said += text))
  child.ended = new Promise((ok) => child.on('exit', (code) => ok((children.delete(child), code))))
  return child
}
const answers = (port) => fetch(`http://localhost:${port}/api/v1/health`).then((r) => r.ok, () => false)
/** Starts it, waits until it answers on `port`, runs `act`, stops it. */
async function running(port, flags, env, act) {
  const child = launch(flags, env)
  try {
    for (const end = Date.now() + 30_000; !(await answers(port)); await new Promise((r) => setTimeout(r, 200))) {
      if (child.exitCode !== null || Date.now() > end) fail(`no server on the port asked for (${port}): ${child.said.slice(-600)}`)
    }
    await act(`http://localhost:${port}`)
  } finally {
    child.kill('SIGTERM')
    await child.ended
  }
}
/** It must refuse to start, saying each of `words`. */
async function refused(what, flags, env, ...words) {
  const child = launch(flags, env)
  const timer = setTimeout(() => child.kill('SIGKILL'), 20_000)
  const code = await child.ended
  clearTimeout(timer)
  if (!code) fail(`${what}: the server ${code === 0 ? 'ended without an error' : 'started'}`)
  for (const word of words) if (!child.said.includes(word)) fail(`${what}: the message doesn't say “${word}”: ${child.said}`)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
/** What the server's System page shows, reached with the keyboard alone: the data folder, its hint, and the Setup rows. */
async function system(url) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 1000 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${url}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.keyboard.press('Enter')
  await page.waitForURL(`${url}/`)
  await shown(page)
  await page.getByRole('button', { name: /profile, settings and servers/ }).press('Enter')
  await page.getByRole('menuitem').and(page.locator('[href^="/server/"]')).first().press('Enter')
  await page.getByRole('navigation', { name: 'Overview sections' }).getByRole('link', { name: 'System', exact: true }).press('Enter')
  const about = page.getByRole('region', { name: 'About this server' })
  const data = about.getByRole('textbox', { name: 'Data folder' })
  await data.waitFor()
  const said = { folder: await data.inputValue(), text: await about.innerText() }
  await page.screenshot({ path: join(out, `system-${new URL(url).port}.png`), fullPage: true })
  await page.context().close()
  return said
}
const shows = (said, dir, ...texts) => {
  if (said.folder !== dir) fail(`the data folder shown is ${said.folder}, not ${dir}`)
  const text = said.text.replace(/\s+/g, ' ')
  for (const wanted of texts) if (!text.includes(wanted)) fail(`the System page doesn't say “${wanted}”: ${text}`)
}

try {
  const [inFile, inEnv, inFlag] = [await freePort(), await freePort(), await freePort()]
  const data = folder('data')
  const file = join(data, 'lithium.toml')
  const common = { ui_dir: ui, discovery: false }

  step('lithium.toml in the data folder: its port, conversions and log level; the app names the file')
  writeFileSync(file, toml({ ...common, port: inFile, max_transcodes: 2, log: 'warn', host: '127.0.0.1' }))
  await running(inFile, ['--data-dir', data], {}, async (url) => {
    await setupOwner(url)
    shows(await system(url), data, 'Set by --data-dir where the server is started', `Config file ${file}`, 'Simultaneous conversions 2', 'Log level warn', 'LAN discovery Off', `Listening on 127.0.0.1:${inFile}`)
  })

  step('a variable wins over the file; what it doesn’t set stays the file’s')
  const env = { LITHIUM_DATA_DIR: data, LITHIUM_PORT: String(inEnv), LITHIUM_MAX_TRANSCODES: '3' }
  await running(inEnv, [], env, async (url) => {
    if (await answers(inFile)) fail('it also listens on the file’s port')
    shows(await system(url), data, 'Set by the LITHIUM_DATA_DIR variable', 'Simultaneous conversions 3', 'Log level warn')
  })

  step('a flag wins over both')
  await running(inFlag, ['--port', String(inFlag), '--max-transcodes', '5'], env, async (url) => {
    if ((await answers(inFile)) || (await answers(inEnv))) fail('it also listens on another port')
    shows(await system(url), data, 'Simultaneous conversions 5', 'Log level warn')
  })

  step('data_dir in a config file elsewhere moves the data folder, and the app says where to change it')
  const moved = folder('moved')
  const elsewhere = join(folder('etc'), 'my-lithium.toml')
  writeFileSync(elsewhere, toml({ ...common, port: inFile, data_dir: moved }))
  await running(inFile, [], { LITHIUM_CONFIG: elsewhere }, async (url) => {
    await setupOwner(url)
    shows(await system(url), moved, `Change data_dir in ${elsewhere}`)
  })

  step('nothing set but the port: the system’s own folder, under this person’s home')
  const home = folder('home')
  await running(inFlag, ['--port', String(inFlag), '--ui-dir', ui, '--discovery', 'false'], { HOME: home, XDG_DATA_HOME: join(home, '.local/share') }, async (url) => {
    await setupOwner(url)
    shows(await system(url), join(home, process.platform === 'darwin' ? 'Library/Application Support/Lithium' : '.local/share/lithium'), 'Start the server with --data-dir /path', 'Config file None, defaults')
  })

  step('a wrong value stops the server, and its message names it')
  const wrong = folder('wrong')
  const bad = join(wrong, 'lithium.toml')
  const start = ['--data-dir', wrong]
  writeFileSync(bad, 'port = "high"\n')
  await refused('a word as the file’s port', start, {}, bad, 'port', 'line 1')
  writeFileSync(bad, 'prot = 9000\n')
  await refused('a typo in the file', start, {}, bad, 'prot', 'expected one of')
  writeFileSync(bad, '')
  await refused('a word as the variable’s port', start, { LITHIUM_PORT: 'high' }, 'high', '--port')
  await refused('a port that doesn’t exist', [...start, '--port', '99999'], {}, '99999', '--port')
  await refused('an unknown log format', [...start, '--log-format', 'xml'], {}, 'xml', '--log-format', 'json')
  await refused('a flag that doesn’t exist', [...start, '--prot', '9000'], {}, '--prot', '--port')
  await refused('a config file that isn’t there', ['--config', join(wrong, 'missing.toml')], {}, 'cannot read config file', 'missing.toml')
  const taken = new URL(process.env.BASE_URL).port
  await refused('a port another program has', [...start, '--port', taken], {}, taken)

  if (errors.length) fail(`page errors:\n${errors.join('\n')}`)
  step('done')
} finally {
  await browser.close()
  children.forEach((child) => child.kill('SIGKILL'))
}
