// What the assistant is told, and what comes of its answers, with a scripted model and a stand-in TMDB:
// - "What is this film about?" on a film's, an episode's page and over the player: the model gets the title on
//   screen and what plays, with where it is; "more like this" follows on;
// - "Something we can all watch": the model gets every profile of the household and reads their tastes; the kid's own
//   question never brings a title above the kid's age, in tiles, buttons or tastes;
// - "Get me the new Dune": Request asks for it only once pressed (a second time is refused, in words); nothing found;
// - "Why did that download fail?": an admin's model reads the failed download behind a long activity log; Sam's never can;
// - "It's the wrong film": Fix the match gives the film its right details;
// - the model down, a refused key (never shown), not JSON, cut short, silent for a minute: said, with Try again.
// One question is asked and answered with the keyboard alone.
// Usage (through the runner): BASE_URL DB TMDB_URL (free: served here; the server's LITHIUM_TMDB_URL) OUT_DIR
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { session } from './fixture.mjs'
import { callTool, failure, fakeModel, finish, KEY, silence, useModel } from './lib/model.mjs'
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

// ---- The stand-in TMDB: the new Dune, and two films called Test Pattern ----
const FILMS = [
  { id: 693134, title: 'Dune: Part Two', release_date: '2024-02-27', overview: 'Paul Atreides unites with the Fremen.' },
  { id: 637254, title: 'Test Pattern', release_date: '2021-02-19', overview: 'A relationship is put to the test.' },
  { id: 4242, title: 'Test Pattern: The Broadcast', release_date: '2019-05-01', overview: 'A night in an empty television studio.', genres: [{ name: 'Mystery' }] },
]
const tmdb = createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  const wanted = (url.searchParams.get('query') ?? '').toLowerCase()
  const film = FILMS.find((f) => url.pathname === `/movie/${f.id}`)
  const body = url.pathname === '/search/movie' ? { results: FILMS.filter((f) => wanted && f.title.toLowerCase().includes(wanted)) } : film
  res.statusCode = body ? 200 : 404
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body ?? {}))
})
await new Promise((ok) => tmdb.listen(Number(new URL(process.env.TMDB_URL).port), '127.0.0.1', ok))

// ---- The people and their titles ----
const alex = await session(base)
const library = async (name) => (await alex.get('/libraries')).find((l) => l.name === name).id
const movies = await library('Movies')
const film = Object.fromEntries((await alex.get(`/libraries/${movies}/items`)).items.map((i) => [i.title, i]))
const heat = film.Heat
const sky = film['Night Sky']
const pattern = film['Test Pattern']
const episode = sql("SELECT id FROM items WHERE kind = 'episode' AND title LIKE 'Cat''s in the Bag%'")
const users = await alex.get('/users')
const id = (name) => users.find((u) => u.username === name).id
await alex.put(`/users/${id('sam')}/libraries`, { library_ids: [movies] })
await alex.put(`/items/${sky.id}/rating`, { content_rating: 'G' })
const kidUid = randomUUID()
await alex.put(`/me/profiles/${kidUid}`, { display_name: 'Mia', max_age: 8, library_ids: [movies] })
const alexUid = (await alex.get('/me/profiles')).find((p) => p.holder).uid
const played = (who, item, ago, times = 1) =>
  sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${times})
       INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration, seconds)
       SELECT ${who}, ${item}, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-${ago} hours', '-' || i || ' minutes'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 10, 10, 10 FROM n`)
// Alex watched a lot: the activity log is long.
played(id('alex'), heat.id, 2, 150)
played(`(SELECT id FROM users WHERE uid = '${kidUid}')`, sky.id, 3)
sql(`INSERT INTO downloads (info_hash, name, source, state, error, added_at) VALUES ('${'a'.repeat(40)}', 'Dusk.2001.1080p', 'magnet:?xt=urn:btih:${'a'.repeat(40)}', 'failed', 'No space left on device', '2026-01-01T00:00:00Z')`)

// ---- The model ----
const ADMIN_TOOLS = ['server_problems', 'match_candidates']
let down = true
const has = (text, part, what) => expect(text.includes(part), `${what}: “${part}” isn’t in:\n${text}`)
const model = await fakeModel((turn) => {
  const { question, system, results, tools, messages } = turn
  expect(turn.key === KEY, 'the key wasn’t sent')
  const admin = system.includes('for Alex') || system.includes('help Alex')
  for (const tool of ADMIN_TOOLS) expect(tools.includes(tool) === (admin && tools.length > 1), `${tool} ${admin ? 'isn’t offered to an admin' : 'is offered to someone who isn’t an admin'}`)
  const [result] = results
  switch (question) {
    case 'What is this film about?':
      has(system, `The title on screen: Heat (id ${heat.id}, Movie, 1995)`, 'on Heat’s page')
      if (!result) return callTool('get_title', { id: heat.id })
      return finish(JSON.parse(result).overview)
    case 'More like this': {
      const before = messages.map((m) => m.content).join('\n')
      has(before, 'What is this film about?', 'the conversation')
      has(before, 'Obsessive master thief', 'the conversation')
      if (!result) return callTool('find_titles', { kinds: ['movie'], genres: ['Drama'] })
      const found = JSON.parse(result).items.map((i) => i.id)
      expect(found.includes(pattern.id) && !found.includes(sky.id), `the dramas found: ${result}`)
      return finish('Another drama.', { sections: [{ title: 'Dramas', item_ids: [pattern.id] }], actions: [{ kind: 'open', label: 'Open it', path: `/libraries/${movies}` }] })
    }
    case 'What happens here?':
      has(system, `The title on screen: Cat's in the Bag... (id ${episode}, Episode`, 'on an episode’s page')
      return finish('Walter and Jesse tie up loose ends.')
    case 'Who plays in this?': {
      has(system, `What plays now: Night Sky (id ${sky.id}`, 'over the player')
      const at = Number(/Playing at (\d+) seconds/.exec(system)?.[1])
      expect(at >= 20 && at < 60, `the player is at 20 s or a little after, the model was told ${at}`)
      return finish('Two strangers on a road trip.')
    }
    case 'Something we can all watch together':
      for (const part of [`Alex (${alexUid})`, `Mia (${kidUid})`]) has(system, part, 'the household')
      if (!result) return callTool('tastes', { uids: [alexUid, kidUid] })
      if (admin) {
        const tastes = JSON.parse(result)
        expect(tastes.length === 2 && tastes[0].recent_titles.includes('Heat') && tastes[0].top_genres.some(([g]) => g === 'Crime') && tastes[1].name === 'Mia' && tastes[1].recent_titles.join() === 'Night Sky', `the tastes: ${result}`)
      } else {
        expect(!result.includes('Heat') && result.includes('Night Sky'), `Mia’s model reads of a film above her age: ${result}`)
        if (results.length === 1) return callTool('search', { query: 'Heat' })
        expect(!results[1].includes('"Heat"'), `Mia’s search finds Heat: ${results[1]}`)
      }
      return finish('For all of you.', {
        sections: [{ title: 'Together', item_ids: [heat.id, sky.id] }],
        actions: [{ kind: 'play', label: 'Play Heat', item_ids: [heat.id] }, { kind: 'play', label: 'Play Night Sky', item_ids: [sky.id] }, { kind: 'rematch', label: 'Fix the match', item_ids: [sky.id], provider_id: '4242' }],
      })
    case 'Get me the new Dune': {
      if (!result) return callTool('find_to_request', { kind: 'movie', query: 'Dune' })
      const [dune] = JSON.parse(result)
      expect(dune.title === 'Dune: Part Two' && dune.item_id === null && !dune.wanted, `found to request: ${result}`)
      return finish('It isn’t here yet.', { actions: [{ kind: 'request', label: 'Request Dune: Part Two', media: 'movie', provider_id: dune.provider_id }] })
    }
    case 'Get me Nothing Called That':
      if (!result) return callTool('find_to_request', { kind: 'movie', query: 'Nothing Called That' })
      expect(result === '[]', `found: ${result}`)
      return finish('I found no film called that.')
    case 'Why did that download fail?':
      if (!result) return callTool('server_problems', {})
      if (!admin) {
        has(result, 'error', 'Sam’s server problems')
        expect(!result.includes('Dusk'), `Sam’s model reads the server’s problems: ${result}`)
        return finish('Only an admin can see that.')
      }
      for (const part of ['Dusk.2001.1080p', 'No space left on device', 'Warnings and errors', 'Jobs: {']) has(result, part, 'the server’s problems')
      return finish('Dusk failed: the disk is full.')
    case 'This is the wrong film':
      has(system, `The title on screen: Test Pattern (id ${pattern.id}`, 'on Test Pattern’s page')
      if (!result) return callTool('match_candidates', { id: pattern.id, query: 'Test Pattern' })
      expect(JSON.parse(result).some((c) => c.provider_id === '4242' && c.year === 2019), `the candidates: ${result}`)
      return finish('It’s The Broadcast, of 2019.', { actions: [{ kind: 'rematch', label: 'Fix the match', item_ids: [pattern.id], provider_id: '4242' }] })
    // ---- A model in trouble, until `down` is lifted ----
    case 'a server error':
      return down ? failure(500, { error: { message: 'The engine is overloaded' } }) : finish('Back again.')
    case 'a refused key':
      return down ? failure(401, { error: { message: `Incorrect API key provided: ${KEY}` } }) : finish('Back again.')
    case 'a web page instead':
      return down ? failure(200, '<html>502 Bad Gateway</html>') : finish('Back again.')
    case 'an answer cut short':
      return down ? callTool('answer', '{"reply": "Here is a fi') : finish('Back again.')
    case 'no answer':
      return down ? silence : finish('Back again.')
  }
  throw new Error(`an unexpected question: ${question}`)
})
await useModel(alex, model.url)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
async function signedIn(username) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  await page.getByRole('button', { name: 'Ask the assistant' }).waitFor()
  return page
}
const panelOf = (page) => page.getByRole('dialog', { name: 'Assistant' })
/** Asks in the panel (opened from its button, or the keys over the player) and waits for `answer`. */
async function ask(page, question, answer) {
  const panel = panelOf(page)
  if (!(await panel.isVisible())) await page.keyboard.press(ASK)
  await panel.getByRole('textbox', { name: 'Ask the assistant' }).fill(question)
  await page.keyboard.press('Enter')
  // The first question of each person asks before anything goes to the model.
  const allow = page.getByRole('alertdialog').getByRole('button', { name: 'Allow' })
  await Promise.race([allow.waitFor(), panel.locator('[data-exchange]').filter({ hasText: question }).first().waitFor()])
  if (await allow.isVisible()) await allow.click()
  const said = panel.locator('[data-exchange]').filter({ hasText: question }).last()
  await Promise.race([said.getByText(answer).waitFor({ timeout: 20_000 }), said.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 20_000 })]).catch(() => {})
  model.check()
  expect(await said.getByText(answer).isVisible(), `“${question}” is answered: ${await said.innerText().catch(() => 'nothing')}`)
  return said
}
const open = async (page, path) => {
  await page.goto(`${base}${path}`)
  await shown(page)
}

try {
  const page = await signedIn('alex')

  // A minute of silence: waited for in its own window while the rest goes on.
  const waiting = await signedIn('rita')
  await waiting.keyboard.press(ASK)
  await panelOf(waiting).getByRole('textbox').fill('no answer')
  await waiting.keyboard.press('Enter')
  await waiting.getByRole('alertdialog').getByRole('button', { name: 'Allow' }).click()
  await waiting.locator('[data-assistant-button] [data-ring]').waitFor()

  step('on a film’s page, “this film” is that film; “more like this” follows on')
  await open(page, `/title/tmdb-${heat.external_ids.tmdb}`)
  await page.getByRole('heading', { level: 1, name: 'Heat' }).waitFor()
  await ask(page, 'What is this film about?', /Obsessive master thief/)
  const more = await ask(page, 'More like this', 'Another drama.')
  await more.getByRole('region', { name: 'Dramas' }).getByRole('link', { name: /Test Pattern/ }).first().waitFor()
  await page.screenshot({ path: `${out}/assistant-answers-page.png` })

  step('on an episode’s page, it’s that episode')
  await open(page, '/title/thetvdb-81189~1e2')
  await page.getByRole('heading', { level: 1, name: /Cat's in the Bag/ }).waitFor()
  await ask(page, 'What happens here?', 'Walter and Jesse tie up loose ends.')

  step('over the player, it’s what plays, where it is')
  await open(page, `/title/tmdb-${sky.external_ids.tmdb}`)
  await page.getByRole('main').getByRole('button', { name: /^(Play|Resume)/ }).first().click()
  await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3, null, { timeout: 30_000 })
  await page.evaluate(() => (document.querySelector('video').currentTime = 20))
  await page.waitForFunction(() => document.querySelector('video').currentTime > 20.5)
  const over = await ask(page, 'Who plays in this?', 'Two strangers on a road trip.')
  // Once the panel has slid in, the answer is what shows there, not the player.
  const inFront = (e) => e.contains(document.elementFromPoint(...(({ x, y, width, height }) => [x + width / 2, y + height / 2])(e.getBoundingClientRect())))
  await page.waitForFunction(inFront, await over.elementHandle(), { timeout: 10_000 }).catch(() => {
    throw new Error('the answer is behind the player')
  })
  await page.screenshot({ path: `${out}/assistant-answers-player.png` })
  await page.keyboard.press('Escape')
  await panelOf(page).waitFor({ state: 'detached' })
  expect(await page.locator('video').count(), 'Escape in the panel closed the player too')

  step('something for the whole household: every profile’s tastes are read')
  await open(page, '/')
  const together = await ask(page, 'Something we can all watch together', 'For all of you.')
  await together.getByRole('region', { name: 'Together' }).getByRole('link', { name: /Heat/ }).first().waitFor()

  step('asked by the kid: nothing above her age, whatever the model says')
  const kid = await signedIn('alex')
  await open(kid, '/profiles')
  await kid.getByRole('button', { name: 'Mia' }).click()
  await kid.waitForURL(`${base}/`)
  await shown(kid)
  const hers = await ask(kid, 'Something we can all watch together', 'For all of you.')
  await hers.getByRole('button', { name: 'Play Night Sky' }).waitFor()
  await hers.getByRole('region', { name: 'Together' }).getByRole('link', { name: /Night Sky/ }).first().waitFor()
  expect(!(await hers.innerText()).includes('Heat'), `Mia is shown Heat:\n${await hers.innerText()}`)
  expect(!(await hers.getByRole('button', { name: 'Fix the match' }).count()), 'Mia is offered Fix the match')
  await kid.screenshot({ path: `${out}/assistant-answers-kid.png` })
  await kid.context().close()

  step('Sam asks for the new Dune with the keyboard alone: Request asks for it once pressed')
  const sam = await signedIn('sam')
  await sam.keyboard.press(ASK)
  await panelOf(sam).getByRole('textbox').and(sam.locator(':focus')).waitFor()
  await sam.keyboard.type('Get me the new Dune')
  await sam.keyboard.press('Enter')
  const dont = sam.getByRole('alertdialog').getByRole('button', { name: 'Don’t send' })
  await dont.and(sam.locator(':focus')).waitFor()
  await sam.keyboard.press('Tab')
  await sam.keyboard.press('Enter')
  const request = panelOf(sam).getByRole('button', { name: 'Request Dune: Part Two' })
  await request.waitFor({ timeout: 20_000 }).catch(() => {})
  model.check()
  const requests = async () => (await alex.get('/requests?scope=all')).filter((r) => r.provider_id === '693134')
  expect(!(await requests()).length, 'Dune was requested before the button was pressed')
  for (let i = 0; i < 12 && !(await request.evaluate((e) => e === document.activeElement)); i++) await sam.keyboard.press('Shift+Tab')
  expect(await request.evaluate((e) => e === document.activeElement), 'Tab never reaches the Request button')
  await sam.keyboard.press('Enter')
  await sam.getByText('Requested. You’ll be told when it’s in.').waitFor()
  expect((await requests()).length === 1, 'no request reached the server')
  await sam.screenshot({ path: `${out}/assistant-answers-request.png` })
  await sam.keyboard.press('Enter')
  await sam.getByText(/already/i).first().waitFor()
  expect((await requests()).length === 1, 'pressed twice, it was requested twice')

  step('nothing found is said, and Sam’s model can’t read the server’s problems')
  const none = await ask(sam, 'Get me Nothing Called That', 'I found no film called that.')
  expect(!(await none.getByRole('button').count()), 'buttons under an answer that found nothing')
  await ask(sam, 'Why did that download fail?', 'Only an admin can see that.')
  await sam.context().close()

  step('the admin is told why a download failed')
  await ask(page, 'Why did that download fail?', 'Dusk failed: the disk is full.')

  step('the wrong film gets its right match')
  await open(page, `/title/tmdb-${pattern.external_ids.tmdb}`)
  await page.getByRole('heading', { level: 1, name: 'Test Pattern' }).waitFor()
  const wrong = await ask(page, 'This is the wrong film', 'It’s The Broadcast, of 2019.')
  expect((await alex.get(`/items/${pattern.id}`)).external_ids.tmdb === '637254', 'matched again before the button was pressed')
  await wrong.getByRole('button', { name: 'Fix the match' }).click()
  await page.getByText('Matched again.').waitFor()
  expect((await alex.get(`/items/${pattern.id}`)).external_ids.tmdb === '4242', 'the film kept its wrong match')
  // The page behind follows.
  await page.keyboard.press('Escape')
  await panelOf(page).waitFor({ state: 'detached' })
  await page.getByRole('heading', { level: 1, name: 'Test Pattern: The Broadcast' }).waitFor()
  await page.getByRole('main').getByText('A night in an empty television studio.').waitFor()
  await page.screenshot({ path: `${out}/assistant-answers-match.png` })

  step('the model in trouble: said plainly, the key never shown')
  await open(page, '/')
  const troubles = { 'a server error': /didn't answer: 500 — The engine is overloaded/, 'a refused key': /didn't answer: 401 — Incorrect API key provided: …/, 'a web page instead': /didn't answer/, 'an answer cut short': /didn't answer/ }
  for (const [question, said] of Object.entries(troubles)) {
    const failed = await ask(page, question, said)
    await failed.getByRole('button', { name: 'Try again' }).waitFor()
  }
  expect(!(await page.locator('body').innerText()).includes(KEY), 'the model’s key shows')
  await page.screenshot({ path: `${out}/assistant-answers-failed.png` })

  step('a silent model is given up after a minute')
  await panelOf(waiting).getByText('no answer within 60 seconds').first().waitFor({ timeout: 70_000 })

  step('once the model is back, Try again answers')
  down = false
  for (const [who, question] of [[page, 'a refused key'], [waiting, 'no answer']]) {
    await panelOf(who).locator('[data-exchange]').filter({ hasText: question }).last().getByRole('button', { name: 'Try again' }).click()
    await panelOf(who).locator('[data-exchange]').last().getByText('Back again.').waitFor()
    model.check()
  }

  expect(!errors.length, `page errors: ${errors.join('\n')}`)
  console.log('✓ assistant-answers')
} catch (e) {
  for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: `${out}/failed-${i}.png` }).catch(() => {})
  model.check()
  throw e
} finally {
  await browser.close()
  model.close()
  tmdb.close()
}
