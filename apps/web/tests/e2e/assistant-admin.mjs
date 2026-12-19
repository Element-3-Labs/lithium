// An admin's assistant runs the server, with a scripted model:
// - "Pause Dusk": it finds the download and pauses it at once; the Downloads page shows it paused;
// - "Stop sharing at ratio 2": a settings change waits on a card saying what it sends; Cancel changes nothing,
//   Apply (with the keyboard alone) changes the setting;
// - Downloads turned off in Server settings › AI models › Assistant: it refuses, says so, and changes nothing.
// Usage (through the runner): BASE_URL DB OUT_DIR
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { callTool, fakeModel, finish, useModel } from './lib/model.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const expect = (ok, message) => {
  if (!ok) throw new Error(message)
}
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, statement]).toString().trim()
const ASK = process.platform === 'darwin' ? 'Meta+KeyI' : 'Control+KeyI'

const alex = await session(base)
const hash = 'd'.repeat(40)
sql(`INSERT INTO downloads (info_hash, name, source, state, added_at) VALUES ('${hash}', 'Dusk.2001.1080p', 'magnet:?xt=urn:btih:${hash}', 'queued', '2026-01-01T00:00:00Z')`)
const dusk = Number(sql(`SELECT id FROM downloads WHERE info_hash = '${hash}'`))
const stateOf = () => sql(`SELECT state FROM downloads WHERE id = ${dusk}`)
const ratio = async () => (await alex.get('/settings/downloads')).seed_ratio
const before = await ratio()
expect(before !== 2, 'the share ratio is 2 already')

// ---- The model: one API call per question, then the tool's answer said back ----
const model = await fakeModel(({ question, results, tools }) => {
  expect(tools.includes('api_call') && tools.includes('list_downloads'), `an admin isn’t offered the server’s tools: ${tools}`)
  const [first, second] = results
  switch (question) {
    case 'Pause Dusk': {
      if (!first) return callTool('list_downloads', {})
      if (!second) {
        const found = JSON.parse(first).downloads.find((d) => d.name.startsWith('Dusk'))
        expect(found, `Dusk isn’t in the downloads: ${first}`)
        return callTool('api_call', { method: 'POST', path: `/downloads/${found.id}/pause` })
      }
      return finish(second.startsWith('error') ? `I couldn’t: ${second.replace(/^error: /, '')}` : 'Paused Dusk.')
    }
    case 'Stop sharing at ratio 2':
      if (!first) return callTool('api_call', { method: 'PUT', path: '/settings/downloads', body: { seed_ratio: 2 }, summary: 'Stop sharing at ratio 2' })
      expect(first.includes('Apply'), `the change didn’t wait for Apply: ${first}`)
      return finish('That waits for your Apply.')
  }
  throw new Error(`an unexpected question: ${question}`)
})
await useModel(alex, model.url)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  await page.getByRole('button', { name: 'Ask the assistant' }).waitFor()
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
  const panel = page.getByRole('dialog', { name: 'Assistant' })
  async function ask(question, answer) {
    if (!(await panel.isVisible())) await page.keyboard.press(ASK)
    await panel.getByRole('textbox', { name: 'Ask the assistant' }).fill(question)
    await page.keyboard.press('Enter')
    const allow = page.getByRole('alertdialog').getByRole('button', { name: 'Allow' })
    await Promise.race([allow.waitFor(), panel.locator('[data-exchange]').filter({ hasText: question }).first().waitFor()])
    if (await allow.isVisible()) await allow.click()
    const said = panel.locator('[data-exchange]').filter({ hasText: question }).last()
    // the wait's own result: a second isVisible() races the exchange re-rendering when its card arrives
    const answered = await said.getByText(answer).waitFor({ timeout: 60_000 }).then(() => true, () => false)
    model.check()
    expect(answered,`“${question}” is answered: ${await said.innerText().catch(() => 'nothing')}`)
    return said
  }

  step('“Pause Dusk”: done at once, and the Downloads page shows it paused')
  await ask('Pause Dusk', 'Paused Dusk.')
  expect(stateOf() === 'paused', `Dusk is ${stateOf()}`)
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })
  await page.goto(server('/downloads'))
  await shown(page)
  await page.getByRole('main').getByText('Dusk.2001.1080p').first().waitFor()
  await page.getByRole('main').getByText(/Paused/).first().waitFor()

  step('a settings change waits on a card; Cancel changes nothing')
  let said = await ask('Stop sharing at ratio 2', 'That waits for your Apply.')
  let card = said.locator('[data-change]')
  await card.getByText('Stop sharing at ratio 2').waitFor()
  await card.getByText('Set /settings/downloads').waitFor()
  await card.getByText('seed_ratio: 2').waitFor()
  await page.screenshot({ path: `${out}/assistant-admin-card.png` })
  expect((await ratio()) === before, 'the setting changed before Apply')
  await card.getByRole('button', { name: 'Cancel' }).click()
  await card.getByText('Cancelled: nothing changed.').waitFor()
  expect((await ratio()) === before, 'Cancel changed the setting')

  step('asked again, Apply with the keyboard alone changes it')
  said = await ask('Stop sharing at ratio 2', 'That waits for your Apply.')
  card = said.locator('[data-change]')
  const apply = card.getByRole('button', { name: 'Apply' })
  await apply.waitFor()
  for (let i = 0; i < 20 && !(await apply.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Shift+Tab')
  expect(await apply.evaluate((e) => e === document.activeElement), 'Tab never reaches Apply')
  await page.keyboard.press('Enter')
  await card.getByText('Applied.').waitFor()
  expect((await ratio()) === 2, `the share ratio is ${await ratio()} after Apply`)
  await page.screenshot({ path: `${out}/assistant-admin-applied.png` })
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })

  step('Downloads turned off in the assistant’s settings: it refuses, and says so')
  sql(`UPDATE downloads SET state = 'queued' WHERE id = ${dusk}`)
  await page.goto(server('/settings/models'))
  await shown(page)
  const toggle = page.getByRole('switch', { name: 'Downloads' })
  const section = page.getByRole('main').getByRole('button', { name: /^Assistant/ })
  await section.waitFor()
  if ((await section.getAttribute('aria-expanded')) === 'false') await section.click()
  await toggle.waitFor()
  expect((await toggle.getAttribute('aria-checked')) === 'true', 'Downloads starts off')
  await toggle.click()
  for (let i = 0; i < 20 && (await alex.get('/assistant/settings')).admin_groups.includes('downloads'); i++) await page.waitForTimeout(250)
  expect(!(await alex.get('/assistant/settings')).admin_groups.includes('downloads'), 'the switch didn’t turn Downloads off')
  await page.screenshot({ path: `${out}/assistant-admin-switches.png` })
  const was = stateOf()
  await ask('Pause Dusk', /turned off for the assistant/)
  expect(stateOf() === was, `Dusk went from ${was} to ${stateOf()} with Downloads off`)

  expect(!errors.length, `page errors: ${errors.join('\n')}`)
  console.log('✓ assistant-admin')
} catch (e) {
  for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: `${out}/failed-${i}.png` }).catch(() => {})
  model.check()
  throw e
} finally {
  await browser.close()
  model.close()
  await alex.put('/assistant/settings', { ...(await alex.get('/assistant/settings')), admin_groups: undefined }).catch(() => {})
}
