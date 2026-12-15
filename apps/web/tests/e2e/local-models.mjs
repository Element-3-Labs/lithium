// Local AI models: Server settings → AI models → Run on this server lists models sized to the
// server's memory; with Advanced settings, any GGUF file from Hugging Face downloads (its progress
// shown), joins the AI models, becomes the assistant's in one tap, passes the test, answers the
// assistant, and is removed with its file after a confirmation.
// Usage: BASE_URL=http://localhost:18802 LOCAL_AI_URL=<the stand-in> BROWSERS=chrome OUT_DIR=… node tests/e2e/local-models.mjs
// The server has an `alex` / "a long password" owner account, and runs models through the stand-in
// Hugging Face and llama-server the runner starts (never the real ones).
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const hub = process.env.LOCAL_AI_URL
mkdirSync(out, { recursive: true })
if (!hub) throw new Error('LOCAL_AI_URL is needed')

const step = (text) => console.log(`• ${text}`)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  const admin = await session(base)
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`

  step('Run on this server lists models with their size and the memory they need')
  await page.goto(server('/settings/models'))
  const card = page.getByRole('region', { name: 'Run on this server' })
  await card.getByText(/This server has \d+ GB of memory/).waitFor()
  await card.getByRole('listitem').filter({ hasText: 'Qwen 3.5 4B' }).getByText('needs 8 GB of memory').waitFor()
  if (await card.getByLabel('Any GGUF file from Hugging Face').count()) throw new Error('the address field shows without Advanced settings')

  step('with Advanced settings, a GGUF file from Hugging Face downloads, its progress shown')
  await page.getByRole('switch', { name: 'Advanced settings' }).click()
  await card.getByLabel('Any GGUF file from Hugging Face').fill(`${hub}/org/tiny-GGUF/blob/main/Tiny-Model-Q4.gguf`)
  await card.getByRole('button', { name: 'Download', exact: true }).click()
  await card.getByRole('progressbar', { name: 'Downloading Tiny-Model-Q4' }).waitFor()
  await page.screenshot({ path: `${out}/local-models-downloading.png` })
  const row = card.getByRole('listitem').filter({ hasText: 'Tiny-Model-Q4' })
  await row.getByRole('button', { name: 'Use Tiny-Model-Q4 for the assistant' }).waitFor({ timeout: 20_000 })
  const models = page.getByRole('listitem').filter({ hasText: 'On this server · Tiny-Model-Q4' })
  await models.waitFor()

  step('one tap makes it the assistant’s; it passes the test, loaded on the server')
  await row.getByRole('button', { name: 'Use Tiny-Model-Q4 for the assistant' }).click()
  await page.getByText('The assistant answers with it now').waitFor()
  const id = (await admin.get('/models')).find((m) => m.kind === 'local')?.id
  const settings = await admin.get('/assistant/settings')
  if (!id || settings.default_model !== id) throw new Error(`settings: ${JSON.stringify(settings)}`)
  await models.getByRole('button', { name: 'Test' }).click()
  await models.getByText('It answers.').waitFor()
  await page.reload()
  await card.getByRole('listitem').filter({ hasText: 'Tiny-Model-Q4' }).getByText('Loaded').waitFor()
  await page.screenshot({ path: `${out}/local-models.png`, fullPage: true })

  step('the assistant answers with it')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+KeyI' : 'Control+KeyI')
  const panel = page.getByRole('dialog', { name: 'Assistant' })
  const field = panel.getByRole('textbox', { name: 'Ask the assistant' })
  await field.fill('hello')
  await field.press('Enter')
  await panel.getByText('Hello from the model on this server.').last().waitFor({ timeout: 20_000 })
  await page.keyboard.press('Escape')

  step('removed after a confirmation, it leaves the models and the list offers it again')
  await models.getByRole('button', { name: 'Remove' }).click()
  const dialog = page.getByRole('alertdialog', { name: 'Remove Tiny-Model-Q4?' })
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await models.waitFor({ state: 'detached' })
  await card.getByRole('listitem').filter({ hasText: 'Tiny-Model-Q4' }).waitFor({ state: 'detached' })
  if ((await admin.get('/models')).some((m) => m.kind === 'local')) throw new Error('the model is still there')
  if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`)
  console.log('local-models: ok')
} finally {
  await browser.close()
}
