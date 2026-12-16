// The assistant's model on a show and on subtitles, with a scripted model:
// - "Previously on…" shows on a show left for two weeks (not on one watched yesterday or never), tells the model
//   only the episodes finished, never the one in progress nor a special not watched, is kept, moves on with the
//   next episode, and when the model fails says so and can be asked again;
// - "Translate to French…" in the player: 130 lines in their order, every timing kept, a short batch asked again,
//   a model that loses lines said plainly and tried again; the track stays for the next playback.
// Usage: BASE_URL=http://localhost:18802 DB=…/lithium.db OUT_DIR=… node tests/e2e/recap-translate.mjs
// The server has an `alex` owner ("a long password") and Breaking Bad's first three episodes; FFmpeg on the PATH.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { failure, fakeModel, json, useModel } from './lib/model.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18802'
const out = process.env.OUT_DIR ?? '.impeccable/review'
mkdirSync(out, { recursive: true })
const step = (text) => console.log(`• ${text}`)
const expect = (ok, message) => {
  if (!ok) throw new Error(message)
}
const sql = (statement) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', process.env.DB, statement]).toString().trim()

// ---- A film with 130 short lines (three batches for the model), some on two rows ----
const folder = join(out, 'talk', 'Talk (2020)')
mkdirSync(folder, { recursive: true })
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=navy:s=320x180:d=60:r=10', '-f', 'lavfi', '-i', 'anullsrc=d=60', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', join(folder, 'Talk (2020).mp4')])
const stamp = (ms) => `00:00:${String(Math.floor(ms / 1000)).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`
const lines = Array.from({ length: 130 }, (_, i) => ({ start: 500 + i * 437, end: 500 + i * 437 + 391, text: i % 10 === 3 ? `Line ${i}\nand its second row` : `Line ${i}` }))
writeFileSync(join(folder, 'Talk (2020).en.srt'), lines.map((l, i) => `${i + 1}\n${stamp(l.start)} --> ${stamp(l.end)}\n${l.text}\n`).join('\n'))
const french = (text) => text.replace('Line', 'Réplique').replace('and its second row', 'et sa seconde ligne')

// ---- Breaking Bad: two episodes finished 20 days ago, the third begun, a special never watched ----
const alex = await session(base)
const show = (await alex.get('/search?q=Breaking%20Bad')).find((i) => i.kind === 'show')
const bear = (await alex.get('/search?q=The%20Bear')).find((i) => i.kind === 'show')
const [season] = await alex.get(`/items/${show.id}/children`)
const episodes = (await alex.get(`/items/${season.id}/children`)).sort((a, b) => a.index_number - b.index_number)
const story = ['Walter starts cooking.', 'A body is dissolved.', 'SPOILER the prisoner dies.']
episodes.forEach((e, i) => sql(`UPDATE items SET overview = '${story[i]}' WHERE id = ${e.id}`))
sql(`INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, added_at, index_number) VALUES (${show.library_id}, ${show.id}, 'season', 'Specials', 'specials', 'season-0', '2026-01-01T00:00:00Z', 0);
     INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, added_at, index_number, overview) VALUES (${show.library_id}, last_insert_rowid(), 'episode', 'Making of', 'making of', 'episode-1', '2026-01-01T00:00:00Z', 1, 'SPOILER how it ends.')`)
const state = (episode, { watched, days }) =>
  sql(`INSERT INTO user_item_state (user_id, item_id, watched, position, duration, last_played_at)
       SELECT id, ${episode}, ${watched ? 1 : 0}, ${watched ? 0 : 8}, 20, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${days} days') FROM users WHERE username = 'alex'
       ON CONFLICT (user_id, item_id) DO UPDATE SET watched = excluded.watched, position = excluded.position, last_played_at = excluded.last_played_at`)
state(episodes[0].id, { watched: true, days: 22 })
state(episodes[1].id, { watched: true, days: 21 })
state(episodes[2].id, { watched: false, days: 20 })

// ---- The model ----
let trouble = true
let told = 0
let short = 0
const model = await fakeModel(({ system, question }) => {
  if (system.startsWith('You write "Previously on" recaps')) {
    if (trouble) return failure(503, { error: { message: 'The engine is loading' } })
    told++
    expect(question.startsWith('Breaking Bad'), `the recap is of ${question}`)
    expect(question.includes(story[0]) && question.includes(story[1]), `the recap misses an episode watched: ${question}`)
    if (told === 1) {
      expect(!question.includes('SPOILER'), `the recap tells what wasn’t watched: ${question}`)
      return json({ recap: 'Walter cooked, then there was a body.' })
    }
    expect(question.includes(story[2]) && !question.includes('how it ends'), `once the third is watched, the recap is of: ${question}`)
    return json({ recap: 'The prisoner is dead.' })
  }
  expect(system.includes('`fre`'), `translated into another language than French: ${system}`)
  const asked = JSON.parse(question)
  if (trouble) return json({ lines: asked.slice(1).map(french) })
  // One batch comes back a line short the first time, as small models do.
  if (asked[0] === 'Line 60' && !short++) return json({ lines: asked.slice(1).map(french) })
  return json({ lines: asked.map(french) })
})
await useModel(alex, model.url)
await alex.post('/libraries', { name: 'Talks', kind: 'movies', folders: [join(out, 'talk')] })
let film
for (let i = 0; i < 120 && !film?.files?.length; i++) {
  await new Promise((r) => setTimeout(r, 250))
  const found = (await alex.get('/search?q=Talk')).find((i) => i.title === 'Talk')
  film = found && (await alex.get(`/items/${found.id}`))
}
expect(film, 'the film was not scanned')

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR' })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const open = async (path) => {
  await page.goto(`${base}${path}`)
  await shown(page)
}
try {
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)

  step('a show left for weeks offers “Previously on…”; the model failing is said')
  await open(`/title/s-${await key()}-${show.id}`)
  const button = page.getByRole('main').getByRole('button', { name: 'Previously on…' })
  await button.waitFor()
  const recap = page.getByRole('dialog', { name: 'Previously on Breaking Bad' })
  await button.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Allow' }).click()
  await recap.getByText(/didn't answer: 503 — The engine is loading/).waitFor()
  await page.screenshot({ path: `${out}/recap-failed.png` })
  await page.keyboard.press('Escape')
  await recap.waitFor({ state: 'detached' })
  await page.waitForFunction((e) => e === document.activeElement, await button.elementHandle(), { timeout: 5_000 }).catch(async () => {
    throw new Error(`closed, the focus is on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))}, not back on the button`)
  })

  step('opened again, it recaps the two episodes finished, and nothing after')
  trouble = false
  await page.keyboard.press('Enter')
  await recap.getByText('Walter cooked, then there was a body.').waitFor().catch((e) => {
    model.check()
    throw e
  })
  await page.screenshot({ path: `${out}/recap.png` })

  step('kept: the page opened again shows it without asking the model')
  await page.reload()
  await shown(page)
  await button.click()
  await recap.getByText('Walter cooked, then there was a body.').waitFor()
  expect(told === 1, `the model wrote it ${told} times`)
  await page.keyboard.press('Escape')

  step('once the third episode is watched, the recap tells it too')
  state(episodes[2].id, { watched: true, days: 19 })
  await page.reload()
  await shown(page)
  await button.click()
  await recap.getByText('The prisoner is dead.').waitFor().catch((e) => {
    model.check()
    throw e
  })
  await page.keyboard.press('Escape')

  step('a show watched yesterday, or never, offers none')
  state(episodes[2].id, { watched: true, days: 1 })
  for (const id of [show.id, bear.id]) {
    await open(`/title/s-${await key()}-${id}`)
    await page.getByRole('main').getByRole('button', { name: /^Play|^Resume|^Watch/ }).first().waitFor()
    expect(!(await button.count()), `“Previously on…” on ${id === bear.id ? 'a show never watched' : 'a show watched yesterday'}`)
  }

  const player = page.getByRole('dialog', { name: /^Playing / })
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const subtitles = settings.getByRole('radiogroup', { name: 'Subtitles' })
  const translate = settings.getByRole('button', { name: /^Translat(e|ing) to French…$/ })
  async function playToSettings() {
    await open(`/title/s-${await key()}-${film.id}`)
    await page.getByRole('main').getByRole('button', { name: /^(Resume|Play|From the start)\b/ }).first().click()
    await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3, null, { timeout: 30_000 })
    await toSettings()
  }
  async function toSettings() {
    await page.mouse.move(600, 400)
    await page.mouse.move(620, 420)
    await player.getByRole('button', { name: 'Settings' }).click()
    await subtitles.waitFor()
  }
  /** The showing track's cues, once its first starts with `text` (read at once: the player may load the track again). */
  const cues = async (text) => {
    const read = (t) => {
      const track = [...(document.querySelector('video')?.textTracks ?? [])].find((k) => k.mode === 'showing' && k.cues?.[0]?.text.startsWith(t))
      return track && [...track.cues].map((c) => ({ start: Math.round(c.startTime * 1000), end: Math.round(c.endTime * 1000), text: c.text }))
    }
    const found = await page.waitForFunction(read, text, { timeout: 30_000 }).catch(() => {
      throw new Error(`no track starting with “${text}” shows`)
    })
    return found.jsonValue()
  }
  /** `got` are the film's lines from `from` on, each at its time, counted from where the stream starts (its first may be under way). */
  const aligned = (got, from) => {
    expect(got.length === 130 - from, `${got.length} cues from line ${from}, not ${130 - from}`)
    const start = from && lines[from + 1].start - got[1].start
    got.forEach((c, i) => {
      const l = { start: Math.max(0, lines[from + i].start - start), end: lines[from + i].end - start, text: french(lines[from + i].text) }
      expect(Math.abs(c.start - l.start) <= 1 && Math.abs(c.end - l.end) <= 1 && c.text === l.text, `cue ${i} is ${JSON.stringify(c)}, not ${JSON.stringify(l)}`)
    })
  }

  step('subtitles in English only: “Translate to French…”; a model that loses lines is said')
  await playToSettings()
  trouble = true
  await translate.click()
  await page.getByText('Couldn’t translate them: The model didn\'t answer: the model\'s lines didn\'t line up with the subtitles').waitFor({ timeout: 20_000 })
  await page.screenshot({ path: `${out}/translate-failed.png` })
  expect((await subtitles.getByRole('radio').count()) === 2, 'a failed translation left a track')

  step('tried again, the French track shows, with every line at its time')
  trouble = false
  await translate.click()
  await page.getByText('Translated subtitles added.').waitFor({ timeout: 30_000 }).catch((e) => {
    model.check()
    throw e
  })
  // The player opens again where it was: the lines from there on, each at its time.
  const at = /^Réplique (\d+)/
  const got = await cues('Réplique')
  const from = Number(at.exec(got[0].text)[1])
  aligned(got, from)
  expect(short === 2, 'the short batch wasn’t asked again')
  if (!(await settings.isVisible())) await toSettings()
  await subtitles.getByRole('radio', { name: /French/ }).and(page.locator('[aria-checked=true]')).waitFor()
  expect(!(await translate.count()), '“Translate to French…” stays once there’s a French track')
  await page.screenshot({ path: `${out}/translated.png` })

  step('kept for the next playback, without the model')
  const before = model.asked.length
  await open('/')
  sql(`UPDATE user_item_state SET position = 0 WHERE item_id = ${film.id}`)
  await playToSettings()
  await subtitles.getByRole('radio', { name: /French/ }).click()
  aligned(await cues('Réplique 0'), 0)
  expect(model.asked.length === before, 'translated again')

  model.check()
  expect(!errors.length, `page errors: ${errors.join('\n')}`)
  console.log('✓ recap-translate')
} catch (e) {
  await page.screenshot({ path: `${out}/failed.png` }).catch(() => {})
  model.check()
  throw e
} finally {
  await browser.close()
  model.close()
}

/** The server's key, as pages name it. */
async function key() {
  return encodeURIComponent((await (await fetch(`${base}/api/v1/health`)).json()).public_key)
}
