// AI models: Server settings → AI models adds one (its key never shown again) and tests it; Matches
// chooses it to help and queues the unmatched titles; removing it leaves none.
// Usage: BASE_URL=http://localhost:18802 BROWSERS=chrome OUT_DIR=… node tests/e2e/models.mjs
// The server has an `alex` / "a long password" owner account. The test call is stubbed in the browser.
import { mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright-core'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const browsers = (process.env.BROWSERS ?? 'chrome').split(',')
mkdirSync(out, { recursive: true })

async function run(name) {
  const step = (text) => console.log(`• [${name}] ${text}`)
  const browser = name === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`

  step('add a Claude model: the service fills in its address and model; the key is never shown again')
  // The service's model list, as Anthropic would give it for a good key.
  await page.route(/\/api\/v1\/models\/catalog/, (route) => {
    const keyed = route.request().postDataJSON().api_key
    route.fulfill({
      json: keyed
        ? { models: [{ id: 'claude-opus-5-5', name: 'Claude Opus 5.5' }, { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' }], error: null }
        : { models: [], error: 'enter the API key to see its models' },
    })
  })
  await page.goto(server('/settings/models'))
  await page.getByRole('button', { name: 'Add a model' }).click()
  if ((await page.getByLabel('Address').inputValue()) !== 'https://api.anthropic.com') throw new Error('address not prefilled')
  await page.getByText('Enter the API key to see its models').waitFor()
  await page.getByLabel(/^API key/).fill('sk-e2e-secret')

  step('its models are listed; Custom… types one by hand')
  const model = page.getByRole('combobox', { name: 'Model' })
  await model.waitFor()
  if (!(await model.textContent()).includes('Claude Opus 5.5')) throw new Error('Claude Opus not chosen to start')
  await model.click()
  await page.getByRole('option', { name: 'Custom…' }).click()
  await page.getByRole('textbox', { name: 'Model' }).fill('claude-something')
  await page.getByRole('button', { name: /Choose from its 2 models/ }).click()
  await model.click()
  await page.getByRole('option', { name: /Claude Haiku 5\.5/ }).click()
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  const card = page.getByRole('listitem').filter({ hasText: 'Anthropic Claude · claude-haiku-5-5' })
  await card.waitFor()
  if ((await page.content()).includes('sk-e2e-secret')) throw new Error('the key is on the page')

  step('Test says whether it answers')
  await page.route(/\/api\/v1\/models\/\d+\/test/, (route) => route.fulfill({ json: { ok: true, message: null } }))
  await card.getByRole('button', { name: 'Test' }).click()
  await card.getByText('It answers.').waitFor()
  await page.screenshot({ path: `${out}/models-${name}.png` })

  step('Matches: the model helps, and the unmatched titles are queued')
  await page.goto(server('/matches'))
  await page.getByRole('combobox', { name: 'AI model that helps matching' }).click()
  await page.getByRole('option', { name: 'AI: Anthropic' }).click()
  await page.getByRole('button', { name: 'Match the unmatched with AI' }).click()
  await page.getByText(/with AI in the background|No unmatched title/).waitFor()

  step('removed, no model helps any more')
  await page.goto(server('/settings/models'))
  await card.getByRole('button', { name: 'Remove' }).click()
  await page.getByText('No model yet.').waitFor()
  await page.goto(server('/matches'))
  await page.getByRole('link', { name: 'Let an AI model help' }).waitFor()

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log(`✓ [${name}] models test passed`)
  await browser.close()
}

for (const name of browsers) await run(name)
