// What people are told about new titles, and how it looks where it lands: stand-in Discord, ntfy and webhook
// keep what the server really sends. A new film arrives on Discord and ntfy with 🍿 and its own poster, three
// at once with a row of posters, and the webhook gets the same words without a picture; music and shows have
// their own emoji, and a show downloaded in two parts is told once. Then, under "New titles", Clips is left out, Horror is skipped (from the keyboard) and new
// seasons don't count: only the rest is told. A Discord that refuses pictures still gets the text; one that's
// down says so on its card.
// Usage: BASE_URL=http://localhost:18803 MEDIA=<the fixture media> FOLDER=<an empty folder> OUT_DIR=… node tests/e2e/new-titles.mjs
// A server with the owner `alex` and no library, that reaches nothing on the internet (see run.mjs).
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { PASSWORD, session } from './fixture.mjs'
import { shown } from './lib/pages.mjs'

const base = process.env.BASE_URL ?? 'http://localhost:18803'
const out = process.env.OUT_DIR ?? '.'
const { MEDIA: media, FOLDER: folder } = process.env
const step = (text) => console.log(`• ${text}`)
const fail = (message) => {
  throw new Error(message)
}

// The stand-ins: each message as { text, picture }, the picture as the bytes of the JPEG it carried.
const got = { discord: [], ntfy: [], webhook: [] }
let discord = 'up'
const decoded = (header = '') => header.replace(/=\?UTF-8\?B\?(.*?)\?=/g, (_, text) => Buffer.from(text, 'base64').toString())
const services = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = Buffer.concat(chunks)
  const type = req.headers['content-type'] ?? ''
  if (req.url === '/discord') {
    if (discord === 'down') return res.destroy()
    if (!type.startsWith('multipart/')) got.discord.push({ text: JSON.parse(body).content, picture: null })
    else if (discord === 'no pictures') return res.writeHead(413).end('{"message":"Request entity too large"}')
    else {
      const form = await new Response(body, { headers: { 'content-type': type } }).formData()
      const file = form.get('files[0]')
      got.discord.push({ text: JSON.parse(form.get('payload_json')).content, type: file.type, picture: Buffer.from(await file.arrayBuffer()) })
    }
  } else if (req.url === '/lithium-e2e') {
    const pictured = req.method === 'PUT'
    got.ntfy.push({ text: `${decoded(req.headers.title)}\n${pictured ? decoded(req.headers.message) : body}`, picture: pictured ? body : null })
  } else got.webhook.push(JSON.parse(body))
  res.end('{}')
})
await new Promise((ok) => services.listen(0, '127.0.0.1', ok))
const at = `http://127.0.0.1:${services.address().port}`
const until = async (what, check, timeout = 60_000) => {
  for (const end = Date.now() + timeout; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
    const found = await check()
    if (found) return found
  }
  const text = ({ text, picture }) => `${text}${picture ? ` [${picture.length} bytes]` : ''}`
  fail(`${what}: Discord got ${JSON.stringify(got.discord.map(text))}, ntfy ${JSON.stringify(got.ntfy.map(text))}, the webhook ${JSON.stringify(got.webhook)}`)
}
/** Waits for the message with exactly `text` on Discord and ntfy, and its words on the webhook. */
const told = async (text) => {
  const on = (list) => until(`“${text}” didn’t arrive`, () => list.find((m) => m.text === text))
  const [title, words] = text.split('\n')
  const messages = { discord: await on(got.discord), ntfy: await on(got.ntfy) }
  // The webhook has no emoji: programs read it.
  const plain = title.replace(/^\S+ /, '')
  messages.webhook = await until(`“${text}” didn’t reach the webhook`, () => got.webhook.find((m) => m.title === plain && m.body === words))
  return messages
}

// The media: a film's folder with its genres and a poster of one colour.
const image = (path, color, size = '400x600') => {
  mkdirSync(dirname(path), { recursive: true })
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${color}:s=${size}`, '-frames:v', '1', path])
}
const clip = join(media, 'Clips/Sunset clip.mp4')
const film = (title, year, genre, color) => {
  const dir = join(folder, 'Films', `${title} (${year})`)
  image(join(dir, 'poster.jpg'), color)
  writeFileSync(join(dir, 'movie.nfo'), `<movie><title>${title}</title><year>${year}</year><genre>${genre}</genre></movie>`)
  cpSync(clip, join(dir, `${title} (${year}).mp4`))
}
const episode = (show, season) => {
  const dir = join(folder, 'Series', show)
  image(join(dir, 'poster.jpg'), 'green')
  writeFileSync(join(dir, 'tvshow.nfo'), `<tvshow><title>${show}</title><genre>Drama</genre></tvshow>`)
  mkdirSync(join(dir, `Season 0${season}`))
  cpSync(clip, join(dir, `Season 0${season}`, `${show} - S0${season}E01.mp4`))
}

const api = await session(base)
const libraries = {}
const library = async (name, kind) => (libraries[name] = (await api.post('/libraries', { name, kind, folders: [join(folder, name)] })).id)
const scan = (name) => api.post(`/libraries/${libraries[name]}/scan`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
/** A picture as a person sees it: its size, and the colours at `points` (fractions of it), as red, green or blue. */
const look = (picture, points) =>
  page.evaluate(
    async ([data, points]) => {
      const image = new Image()
      image.src = `data:image/jpeg;base64,${data}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
      const draw = canvas.getContext('2d')
      draw.drawImage(image, 0, 0)
      const colors = points.map(([x, y]) => {
        const rgb = [...draw.getImageData(x * image.width, y * image.height, 1, 1).data].slice(0, 3)
        return Math.max(...rgb) < 60 ? 'dark' : ['red', 'green', 'blue'][rgb.indexOf(Math.max(...rgb))]
      })
      return { tall: image.height > image.width, colors }
    },
    [picture.toString('base64'), points],
  )
const looks = async (what, message, points, want) => {
  if (!message.picture) fail(`${what}: no picture came`)
  const seen = await look(message.picture, points)
  if (JSON.stringify(seen) !== JSON.stringify(want)) fail(`${what}: the picture is ${JSON.stringify(seen)}, not ${JSON.stringify(want)}`)
}

try {
  step('Settings › Notifications: Discord, ntfy and a webhook are added; Test reaches them')
  await page.goto(`${base}/login`)
  await page.getByLabel('Username').fill('alex')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(`${base}/`)
  await shown(page)
  await page.goto(`${base}/settings/notifications`)
  const card = (name) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Test' }) }).filter({ hasText: name })
  for (const [kind, fields] of [
    ['Discord', { 'Webhook URL': `${at}/discord` }],
    ['ntfy', { Topic: 'lithium-e2e', Server: at }],
    ['Webhook', { URL: `${at}/webhook` }],
  ]) {
    await page.getByRole('button', { name: 'Add a channel' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: kind }).click()
    for (const [label, value] of Object.entries(fields)) await dialog.getByLabel(label).fill(value)
    await dialog.getByRole('button', { name: 'Add', exact: true }).click()
    await card(kind).getByRole('button', { name: 'Test' }).click()
    await page.getByText(`Sent to ${kind}`).waitFor()
  }
  if (!got.discord[0]?.text.startsWith('🔔 ') || !got.discord[0].picture) fail(`the test on Discord: ${got.discord[0]?.text}`)

  step('a library’s first scan is one line')
  film('Old Harbour', 1981, 'Drama', 'red')
  film('The Cellar', 1982, 'Horror', 'blue')
  await library('Films', 'movies')
  await told('🍿 Films is ready\n2 titles')

  step('a new film: 🍿, its title, its own poster; the webhook, the same words without a picture')
  film('Night Ferry', 2001, 'Drama', 'blue')
  await scan('Films')
  const one = await told('🍿 1 new movie\nNight Ferry')
  for (const on of ['discord', 'ntfy']) await looks(`one film on ${on}`, one[on], [[0.5, 0.5]], { tall: true, colors: ['blue'] })
  if (one.discord.type !== 'image/jpeg') fail(`Discord’s picture is ${one.discord.type}`)
  if (JSON.stringify(Object.keys(one.webhook).sort()) !== '["body","key","link","title"]') fail(`the webhook got ${JSON.stringify(one.webhook)}`)

  step('three at once: their posters in a row')
  film('Red Dune', 2002, 'Drama', 'red')
  film('Green Dune', 2003, 'Drama', 'green')
  film('Blue Dune', 2004, 'Drama', 'blue')
  await scan('Films')
  const many = await until('the three films', () => got.discord.find((m) => m.text.startsWith('🍿 3 new movies\n')))
  const order = many.text.split('\n')[1].split(', ').map((title) => title.split(' ')[0].toLowerCase())
  if ([...order].sort().join() !== 'blue,green,red') fail(`the three films: ${many.text}`)
  await looks('three films', many, [[0.18, 0.5], [0.5, 0.5], [0.82, 0.5], [0.005, 0.5]], { tall: false, colors: [...order, 'dark'] })
  writeFileSync(join(out, 'row.jpg'), many.picture)

  step('music is 🎵, shows are 📺, a clip 🆕')
  mkdirSync(join(folder, 'Songs'))
  cpSync(join(media, 'Music/Muse'), join(folder, 'Songs/Muse'), { recursive: true })
  await library('Songs', 'music')
  await told('🎵 Songs is ready\n1 title')
  cpSync(join(media, 'Music/Daft Punk'), join(folder, 'Songs/Daft Punk'), { recursive: true })
  await scan('Songs')
  const album = await told('🎵 1 new Daft Punk album\nDiscovery')
  await looks('the album', album.discord, [[0.5, 0.5]], { tall: false, colors: ['blue'] })
  episode('Long Road', 1)
  await library('Series', 'shows')
  await told('📺 Series is ready\n1 title')
  mkdirSync(join(folder, 'Home videos'))
  cpSync(clip, join(folder, 'Home videos/First clip.mp4'))
  await library('Home videos', 'other')
  await told('🆕 Home videos is ready\n1 title')

  step('a show downloaded in two parts is told once')
  const ahead = got.discord.length
  episode('Mystery Lane', 1)
  await scan('Series')
  episode('Mystery Lane', 2)
  await scan('Series')
  await told('📺 1 new show\nMystery Lane')
  // Past the quiet window and a flush or two: nothing more about it.
  await new Promise((r) => setTimeout(r, 6000))
  const lane = got.discord.slice(ahead).map((m) => m.text)
  if (lane.length !== 1) fail(`told: ${JSON.stringify(lane)}, not one message for Mystery Lane`)

  step('New titles: Home videos left out, Horror skipped from the keyboard, new seasons don’t count')
  await page.reload()
  await page.getByRole('button', { name: /^New titles/ }).click()
  const filters = page.getByRole('region', { name: 'New titles' })
  await filters.getByRole('switch', { name: 'Every library', exact: true }).click()
  await filters.getByRole('switch', { name: 'Home videos', exact: true }).click()
  await filters.getByRole('switch', { name: 'Home videos', exact: true, checked: false }).waitFor()
  const horror = filters.getByRole('button', { name: 'Horror', exact: true })
  await horror.focus()
  // Enter: Space is the player's on buttons.
  await page.keyboard.press('Enter')
  await filters.getByRole('button', { name: 'Horror', exact: true, pressed: true }).waitFor()
  await filters.getByRole('switch', { name: 'New seasons', exact: true }).click()
  await filters.getByRole('switch', { name: 'New seasons', exact: true, checked: false }).waitFor()
  await page.screenshot({ path: `${out}/new-titles.png`, fullPage: true })
  await page.reload()
  await page.getByRole('button', { name: /^New titles/ }).click()
  await filters.getByRole('button', { name: 'Horror', exact: true, pressed: true }).waitFor()
  if (await filters.getByRole('switch', { name: 'Home videos', exact: true }).isChecked()) fail('Home videos came back after a reload')
  if (!(await filters.getByRole('switch', { name: 'Films', exact: true }).isChecked())) fail('Films isn’t kept')

  const before = got.discord.length
  cpSync(clip, join(folder, 'Home videos/Second clip.mp4'))
  await scan('Home videos')
  await until('the second clip isn’t in its library', async () => (await api.get(`/libraries/${libraries['Home videos']}/items`)).total === 2)
  film('Scream Bay', 2010, 'Horror', 'red')
  film('Quiet Bay', 2011, 'Drama', 'green')
  await scan('Films')
  const kept = await told('🍿 1 new movie\nQuiet Bay')
  await looks('the film kept', kept.discord, [[0.5, 0.5]], { tall: true, colors: ['green'] })
  // Only a new season: nothing to say; then a new show come with one episode, told as that episode.
  episode('Long Road', 2)
  await scan('Series')
  await until('season 2 isn’t in its library', async () => {
    const [show] = (await api.get(`/libraries/${libraries.Series}/items`)).items
    return (await api.get(`/items/${show.id}/children`)).length === 2
  })
  episode('Short Road', 1)
  await scan('Series')
  await told('📺 1 new Short Road episode\nS01E01')
  const since = got.discord.slice(before).map((m) => m.text)
  if (since.length !== 2) fail(`told: ${JSON.stringify(since)}, not only Quiet Bay and Short Road`)

  step('Discord refuses the picture: the text still arrives')
  discord = 'no pictures'
  film('Late Train', 2012, 'Drama', 'red')
  await scan('Films')
  const late = await told('🍿 1 new movie\nLate Train')
  if (late.discord.picture || !late.ntfy.picture) fail('the text without its picture: only on Discord')

  step('Discord is down: its card says why')
  discord = 'down'
  await card('Discord').getByRole('button', { name: 'Test' }).click()
  await page.getByText('Discord didn’t get it').waitFor()
  await card('Discord').getByText('Last try failed: It can\'t be reached').waitFor()

  if (errors.length) fail(`page errors:\n${errors.join('\n')}`)
  step('done')
} catch (e) {
  await page.screenshot({ path: `${out}/failed.png`, fullPage: true }).catch(() => {})
  throw e
} finally {
  await browser.close()
  services.close()
}
