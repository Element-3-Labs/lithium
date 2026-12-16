// The AI assistant: the admin connects a model and makes it everyone's (and can close the server's
// models to one person, who is then asked for their own); the floating button sits at the
// bottom right and rises above the music bar; ⌘I (Ctrl+I) opens the chat; a question turns the ring and
// answers with tiles and buttons that act only when pressed (Save as playlist, Play); the person's
// settings hide the button (⌘I still opens it). The shortcuts list's ⌘I is checked in shortcuts.mjs.
// Usage: BASE_URL=http://localhost:18802 ITEM=<a movie id> ALBUM=<an album id> BROWSERS=chrome OUT_DIR=… node tests/e2e/assistant.mjs
// The server has an `alex` / "a long password" owner account. The model is a fake one, served here.
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
const movie = Number(process.env.ITEM)
const album = Number(process.env.ALBUM)
mkdirSync(out, { recursive: true })
if (!movie || !album) throw new Error('ITEM and ALBUM are needed')

/** A model in the OpenAI format, scripted: it searches, then answers with the movie, a playlist and Play. */
const asked = []
const model = createServer((req, res) => {
  let raw = ''
  req.on('data', (chunk) => (raw += chunk))
  req.on('end', () => {
    const body = JSON.parse(raw)
    const tools = (body.tools ?? []).map((t) => t.function.name)
    const searched = body.messages.some((m) => m.role === 'tool')
    asked.push(tools)
    const call = (name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id: `call_${asked.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
    // No tools: the plain check ("answer with ok: true").
    const message = !tools.length
      ? { role: 'assistant', content: JSON.stringify({ ok: true }) }
      : tools.includes('ok')
      ? call('ok', {})
      : !searched && tools.includes('search')
        ? call('search', { query: 'Night Sky' })
        : call('answer', {
            reply: 'Here is one for tonight.',
            sections: [{ title: 'For tonight', item_ids: [movie] }],
            actions: [
              { kind: 'play', label: 'Play Night Sky', item_ids: [movie] },
              { kind: 'save_playlist', label: 'Save as playlist', name: 'Tonight', item_ids: [movie] },
            ],
          })
    // Slow enough to see the ring turn.
    setTimeout(() => {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } }))
    }, 1200)
  })
})
await new Promise((resolve) => model.listen(0, '127.0.0.1', resolve))
const modelUrl = `http://127.0.0.1:${model.address().port}/v1`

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
  const api = (method, path, body) => (method === 'GET' ? admin.get(path) : admin.post(path, body))
  const key = (await (await fetch(`${base}/api/v1/health`)).json()).public_key
  const server = (path) => `${base}/server/${encodeURIComponent(key)}${path}`
  // The movie's page: by its provider id once matched (as titleRef in @lithium/core), else on its server; Play opens it on its server.
  const ids = (await api('GET', `/items/${movie}`)).external_ids ?? {}
  const moviePage = ids.tmdb ? `/title/tmdb-${ids.tmdb}` : ids.imdb ? `/title/imdb-${ids.imdb}` : null

  step('the admin adds a model; the Assistant card makes it the default, and the model can use tools')
  const made = await api('POST', '/models', { name: 'Fake model', kind: 'openai_compatible', endpoint: modelUrl, model: 'fake-1', for_everyone: true })
  await page.goto(server('/settings/models'))
  const card = page.getByRole('listitem').filter({ hasText: 'Fake model' })
  await card.getByText('Everyone’s assistant').waitFor()
  await card.getByRole('button', { name: 'Test' }).click()
  await card.getByText('It answers.').waitFor()
  await page.getByRole('button', { name: /^Assistant/ }).click()
  await page.getByRole('combobox', { name: 'Model for those who choose none' }).click()
  await page.getByRole('option', { name: 'Fake model' }).click()
  await page.getByText('Answers with Fake model').waitFor()
  const settings = await api('GET', '/assistant/settings')
  if (settings.default_model !== made.id || !settings.enabled) throw new Error(`settings: ${JSON.stringify(settings)}`)

  step('the button sits at the bottom right, and rises above the music bar')
  await page.goto(`${base}/`)
  await shown(page)
  const button = page.getByRole('button', { name: 'Ask the assistant' })
  await button.waitFor()
  const before = await button.boundingBox()
  if (before.x + before.width < 1440 - 64 || before.y + before.height < 900 - 64) throw new Error(`not bottom right: ${JSON.stringify(before)}`)
  const local = await page.evaluate(() => JSON.parse(localStorage.getItem('lithium-servers') ?? '[]')[0]?.key)
  await page.goto(`${base}/title/s-${local}-${album}`)
  await page.getByRole('button', { name: 'Play', exact: true }).first().click()
  await page.getByRole('region', { name: /^Now playing/ }).waitFor()
  await page.waitForTimeout(400) // the button's move
  const above = await button.boundingBox()
  if (above.y > before.y - 60) throw new Error(`not above the bar: ${before.y} → ${above.y}`)
  await page.keyboard.press('Space') // pause the music

  step('⌘I opens the chat; the first question asks before anything is sent; allowed, it turns the ring, then answers with a tile and buttons')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+KeyI' : 'Control+KeyI')
  const panel = page.getByRole('dialog', { name: 'Assistant' })
  await panel.getByText('Answered by Fake model').waitFor()
  const field = panel.getByRole('textbox', { name: 'Ask the assistant' })
  await field.fill('a horror movie for tonight')
  const before1 = asked.length
  await field.press('Enter')
  const consent = page.getByRole('alertdialog', { name: 'Send your questions to Fake model?' })
  await consent.getByRole('link', { name: 'Privacy policy' }).waitFor()
  await page.screenshot({ path: `${out}/assistant-consent.png` })
  await consent.getByRole('button', { name: 'Don’t send' }).click()
  await consent.waitFor({ state: 'detached' })
  await page.waitForTimeout(500)
  if (asked.length !== before1 || (await panel.locator('[data-exchange]').count())) throw new Error('asked without permission')
  await field.fill('a horror movie for tonight')
  await field.press('Enter')
  await consent.getByRole('button', { name: 'Allow' }).click()
  await page.locator('[data-assistant-button] [data-ring]').waitFor()
  await page.screenshot({ path: `${out}/assistant-thinking.png` })
  await panel.getByText('Here is one for tonight.').last().waitFor({ timeout: 20_000 })
  await panel.getByRole('heading', { name: 'For tonight' }).waitFor()
  await panel.locator(moviePage ? `a[href$="${moviePage}"]` : `a[href$="-${movie}"]`).first().waitFor()
  await page.locator('[data-assistant-button] [data-ring]').waitFor({ state: 'detached' })
  await page.screenshot({ path: `${out}/assistant-answer.png` })
  if (!asked.some((t) => t.includes('search'))) throw new Error('the model was never offered the search tool')

  step('Save as playlist makes it; nothing was made before it was pressed')
  if ((await api('GET', '/playlists')).some((p) => p.name === 'Tonight')) throw new Error('a playlist made before the button was pressed')
  await panel.getByRole('button', { name: 'Save as playlist' }).click()
  await page.getByText('Playlist “Tonight” saved.').waitFor()
  if (!(await api('GET', '/playlists')).some((p) => p.name === 'Tonight')) throw new Error('no playlist Tonight')

  step('Play opens the film to play it, and the panel closes')
  await panel.getByRole('button', { name: 'Play Night Sky' }).click()
  await page.waitForURL(new RegExp(`/title/s-.*-${movie}`))
  await panel.waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')

  step('Settings → AI assistant: the model in use, and the button turned off')
  await page.goto(`${base}/settings/assistant`)
  await page.getByText('Answers with Fake model').waitFor()
  await page.getByRole('switch', { name: 'Show the assistant button' }).click()
  await page.goto(`${base}/`)
  await shown(page)
  await page.waitForTimeout(500)
  if (await page.locator('[data-assistant-button]').count()) throw new Error('the button still shows')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+KeyI' : 'Control+KeyI')
  await page.getByRole('dialog', { name: 'Assistant' }).waitFor()

  step('the admin closes the server’s models to Sam; Sam is asked for a model of their own')
  await page.goto(server('/users'))
  const sams = page.getByRole('listitem').filter({ has: page.getByText('Sam', { exact: true }) })
  await sams.getByRole('button', { name: 'Edit' }).click()
  let dialog = page.getByRole('dialog', { name: 'Edit Sam' })
  const open = dialog.getByRole('switch', { name: 'Can use this server’s AI models' })
  if ((await open.getAttribute('aria-checked')) !== 'true') throw new Error('the server’s models are closed to Sam by default')
  await open.click()
  await dialog.getByText('Their assistant answers only with a model they add themselves').waitFor()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  const sam = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  sam.on('pageerror', (e) => errors.push(e.message))
  await sam.goto(`${base}/login`)
  await sam.getByLabel('Username').fill('sam')
  await sam.getByLabel('Password').fill('a long password')
  await sam.getByRole('button', { name: 'Sign in' }).click()
  await sam.waitForURL(`${base}/`)
  await shown(sam)
  await sam.waitForTimeout(500)
  if (await sam.locator('[data-assistant-button]').count()) throw new Error('Sam has the button without a model')
  await sam.goto(`${base}/settings/assistant`)
  await sam.getByText('This server’s AI models aren’t open to you').waitFor()
  await sam.getByText('Add a model of your own').first().waitFor()

  step('opened again, the server’s default answers Sam')
  await sams.getByRole('button', { name: 'Edit' }).click()
  dialog = page.getByRole('dialog', { name: 'Edit Sam' })
  await dialog.getByRole('switch', { name: 'Can use this server’s AI models' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await sam.reload()
  await sam.getByText('Answers with Fake model').waitFor()

  if (errors.length) throw new Error(errors.join('\n'))
  console.log('✓ assistant')
} finally {
  await browser.close()
  model.close()
}
