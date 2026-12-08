// Drives the Apple TV app in the tvOS simulator with remote presses, through Appium (lib/tvos.mjs).
// Env: SERVER (host:port), USER_NAME, USER_PASSWORD, OUT, LITHIUM_URL, APPLETV_APP (the simulator
// .app), APPLETV_UDID (a tvOS simulator; default: the first available Apple TV).
import { apiAs, BUNDLE, launch, step } from './lib/tvos.mjs'

const { SERVER, USER_NAME, USER_PASSWORD, OUT, LITHIUM_URL, APPLETV_APP } = process.env

// The API as the same person, to pick titles and check what the app saved (one session, signed out at the end).
const api = apiAs(LITHIUM_URL, USER_NAME, USER_PASSWORD)

// Works on any server (the test fixture, or a real one): the first movie and show of home's shelves.
const libraries = await api('/libraries')
const first = async (kind) => {
  for (const library of libraries.filter((l) => l.kind === kind)) {
    const [item] = (await api(`/libraries/${library.id}/items?limit=1`)).items
    if (item) return { ...item, shelf: library.name }
  }
  throw new Error(`no ${kind} on this server`)
}
const movie = await first('movies')
const show = await first('shows')
const [season] = await api(`/items/${show.id}/children`)
const me = await api('/me')
const { public_key: serverKey } = await fetch(`${LITHIUM_URL}/api/v1/health`).then((r) => r.json())
// Home's rows the server has something for, with the web's titles.
const ROWS = { available: 'Now available', next: 'New episodes for you', top: 'Top watched', listened: 'Top listened', recent: 'Recently added', rediscover: 'Rediscover' }
const homeData = await api(`/home?sections=${Object.keys(ROWS).join(',')}&limit=50`)
const homeRows = Object.entries(ROWS).filter(([key]) => homeData[key]?.length).map(([, title]) => title)
if (!homeRows.includes('Recently added')) throw new Error('nothing recently added on this server')
// The library page's checks: titles newest first, the unwatched count, a letter to jump to; a person in the movie's cast.
const movies = libraries.find((l) => l.id === movie.library_id)
const byYear = (await api(`/libraries/${movies.id}/items?sort=year&order=desc&limit=2`)).items
const unwatched = (await api(`/libraries/${movies.id}/items?unwatched=true&limit=1`)).total
const letters = await api(`/libraries/${movies.id}/items/index?sort=title&order=asc`)
const jumpTo = letters.at(-1)
const [jumpTitle] = (await api(`/libraries/${movies.id}/items?sort=title&order=asc&offset=${jumpTo.offset}&limit=1`)).items
const castOf = async (item) => (await api(`/items/${item.id}`)).credits ?? []
const credit = (await castOf(movie))[0] ?? (await castOf(show))[0]
if (!credit) throw new Error('no cast or crew on this server: metadata is needed for the person page')
const person = await api(`/people/${credit.person_id}`)
const canSwitch = await api('/profiles').then((p) => p.length > 0, () => false)
// Playing changes the movie's place: put it back afterwards, on a real server too.
const before = await api(`/items/${movie.id}`)
console.log(`• on ${SERVER}: movie “${movie.title}”, show “${show.title}” (${season.title})`)

async function restore() {
  const path = `/items/${movie.id}`
  await api(`${path}/progress`, { method: 'PUT', body: JSON.stringify({ position: before.position, duration: before.duration ?? 1 }) })
  const now = await api(path)
  if (before.watched !== now.watched) await api(`${path}/watched`, { method: before.watched ? 'PUT' : 'DELETE' })
}

const tv = await launch({ app: APPLETV_APP, out: OUT })
const { see, press, remote, shot, gone } = tv
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const menuLabel = `${me.display_name}: profile, settings and servers`
/** Home's sidebar and its rows are there. */
const home = async () => {
  await see(menuLabel)
  for (const shelf of new Set([movie.shelf, show.shelf])) await see(shelf)
}

let failed = false
try {
  await tv.start()
  await tv.signIn(SERVER, USER_NAME, USER_PASSWORD)
  await home()
  // Keys land on content: the first tile of the first row.
  if (!(await tv.focusedRect())) throw new Error('nothing focused on Home')
  await wait(1500)
  await shot('home')

  // Home's rows, in the web's words; Home settings hides one (kept on the device) and shows it again.
  await see('Home settings', { button: true })
  for (const row of homeRows) await see(row)
  await see(`Show all ${movies.stats.item_count.toLocaleString('en-US')}`, { button: true })
  await press('Home settings')
  await see('Titles per row')
  await press('Recently added')
  await press('Close')
  await gone('Recently added')
  step('Home settings hide Recently added')
  await press('Home settings')
  await press('Recently added')
  await press('Close')
  await see('Recently added')

  // A movie: play, leave, and the place is kept.
  await press(movie.title)
  await see('Play')
  await see('Back')
  await shot('movie')
  await press('Play')
  // A few seconds in (the fixture's movie lasts 10: at its end the player closes on its own, and it counts as watched).
  await wait(5000)
  await shot('player')
  await remote('menu')
  await see('Resume from', { partial: true })
  const detail = await api(`/items/${movie.id}`)
  if (!(detail.position > before.position)) throw new Error(`progress not saved: ${detail.position}`)
  step(`progress saved at ${detail.position}s`)
  await remote('menu')
  await see('Continue watching')

  // A show: seasons, then episodes.
  await press(show.title)
  await see('Seasons')
  await press(season.title)
  await see('Episodes')
  await shot('season')
  await remote('menu')
  await remote('menu')
  await see('Continue watching')

  // The sidebar: a library page, Menu goes back to Home.
  await press(movie.shelf)
  await see(`${(await api(`/libraries/${movie.library_id}/items?limit=1`)).total.toLocaleString('en-US')} items`)
  await shot('library')
  // Sort: newest first, the first two titles in that order.
  await press('Sort by: Title')
  await press('Release year')
  await see('Sort by: Release year', { button: true })
  if (byYear.length > 1) {
    const [a, b] = await Promise.all(byYear.map((item) => tv.find(item.title, { button: true }).then(tv.rect)))
    if (!(a.y < b.y || (a.y === b.y && a.x < b.x))) throw new Error(`not sorted by year: ${byYear.map((i) => i.title).join(', ')}`)
  }
  step('sorted by release year')
  // Filter: the count says so.
  await press('Unwatched')
  await see(`${unwatched.toLocaleString('en-US')} found · Unwatched`)
  await press('Unwatched')
  await press('Sort by: Release year')
  await press('Title')
  // The letter column: a jump focuses the letter's first title.
  await press(`Jump to ${jumpTo.label}, ${jumpTo.count} ${jumpTo.count === 1 ? 'title' : 'titles'}`)
  await wait(1000)
  if (!(await tv.isFocused(await tv.find(jumpTitle.title, { button: true })))) throw new Error(`the jump to ${jumpTo.label} did not focus ${jumpTitle.title}`)
  step(`jumped to ${jumpTo.label}: ${jumpTitle.title}`)
  await shot('library-sorted')
  await remote('menu')
  await see('Continue watching')

  // A person's page (from a link: the title page's cast comes with appletv-titles).
  await tv.openUrl(`lithium://people/${encodeURIComponent(serverKey)}/${person.id}`)
  await see(person.name)
  await see(`In ${person.credits.length} title${person.credits.length === 1 ? '' : 's'} on this server`)
  await see(person.credits[0].item.title, { button: true })
  await shot('person')
  await remote('menu')
  await see('Continue watching')
  // The Explore row and the user menu, with no server administration.
  await press('Discover')
  await see('Not on Apple TV yet', { partial: true })
  await remote('menu')
  await press(menuLabel)
  await see('Settings', { button: true })
  await see('Declare an issue', { button: true })
  if (await tv.find('Servers you manage', { ms: 1000 }).then(() => true, () => false)) throw new Error('the TV app offers server administration')
  await shot('menu')

  // Profiles.
  if (canSwitch) {
    await press('Switch profile')
    await see('Who’s watching?')
    await shot('profiles')
    await remote('menu')
    await see(menuLabel)
  } else await remote('menu')

  // The navigation sound's switch (Appearance), turned off and on again.
  await press(menuLabel)
  await press('Customize the sidebar')
  const sound = await tv.find('Navigation sound')
  const value = () => tv.wd('GET', `/session/${tv.session()}/element/${sound}/attribute/value`)
  const was = await value()
  await remote('select')
  await wait(600)
  if ((await value()) === was) throw new Error(`the navigation sound switch did not change (${was})`)
  await remote('select')
  step('navigation sound switch')
  await remote('menu')
  await see(menuLabel)

  // Menu on Home leaves the app (to the TV's home screen), as nothing is left to go back to.
  await remote('menu')
  await wait(1500)
  // 4: running in the foreground.
  if ((await tv.wd('POST', `/session/${tv.session()}/execute/sync`, { script: 'mobile: queryAppState', args: [{ bundleId: BUNDLE }] })) === 4) throw new Error('Menu on Home did not leave the app')
  step('Menu on Home leaves the app')

  // The session survives a relaunch.
  await tv.wd('POST', `/session/${tv.session()}/appium/device/terminate_app`, { bundleId: BUNDLE })
  await tv.wd('POST', `/session/${tv.session()}/appium/device/activate_app`, { bundleId: BUNDLE })
  await see(menuLabel, { ms: 30000 })
  step('still signed in after a relaunch')

  await press(menuLabel)
  await press('Settings')
  await press('Sign out')
  await see('Sign in to Lithium')
  await gone(menuLabel)

  // Mistakes: a wrong password, then a server that isn't there.
  await tv.type('Username', USER_NAME)
  await tv.type('Password', 'not the password', 1)
  await see('That username and password don’t match.')
  await shot('sign-in-error')
  await press('Another server')
  await see('Where is your Lithium server?')
  await tv.type('Server address', '127.0.0.1:9')
  await see('No Lithium server answers', { partial: true })
  await shot('connect-error')
  console.log('✓ Apple TV app works')
} catch (e) {
  failed = true
  console.error('✗', e.message)
  await shot('failure').catch(() => {})
} finally {
  await tv.close()
  await restore().catch((e) => console.error('✗ could not restore the movie’s progress:', e.message))
  await api.close()
}
process.exit(failed ? 1 : 0)
