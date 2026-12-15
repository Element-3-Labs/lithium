// Drives the Apple TV app in the tvOS simulator with remote presses, through Appium (lib/tvos.mjs).
// Env: SERVER (host:port), USER_NAME, USER_PASSWORD, OUT, LITHIUM_URL, APPLETV_APP (the simulator
// .app), APPLETV_UDID (a tvOS simulator; default: the first available Apple TV).
import { readFileSync } from 'node:fs'
import { apiAs, BUNDLE, launch, step } from './lib/tvos.mjs'

// The app's version, as its menu names About.
const appVersion = JSON.parse(readFileSync(new URL('../../../appletv/app.json', import.meta.url), 'utf8')).expo.version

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
const movieCast = await castOf(movie)
const credit = movieCast[0] ?? (await castOf(show))[0]
// Credits come with TMDB metadata: without them (a fixture built with no TMDB key) the person steps are skipped, and said so.
const person = credit && (await api(`/people/${credit.person_id}`))
const [episode] = await api(`/items/${season.id}/children`)
// An album and its first track (a music library lists artists or albums).
const music = libraries.find((l) => l.kind === 'music')
let [album] = music ? (await api(`/libraries/${music.id}/items?limit=1`)).items : []
if (album?.kind === 'artist') [album] = await api(`/items/${album.id}/children`)
const tracks = album ? await api(`/items/${album.id}/children`) : []
const [track] = tracks
// The second song's lyrics, when the server has them (Next leads to it).
const nextLyrics = tracks[1] && (await api(`/items/${tracks[1].id}/lyrics`).catch(() => null))
const movieFile = (await api(`/items/${movie.id}`)).files[0]
const movieAudio = movieFile ? (await api(`/files/${movieFile.id}/info`)).audio : []
const episodes = await api(`/items/${season.id}/children`)
const episodeBefore = await api(`/items/${episode.id}`)
// Audio languages as the player names them (ISO 639-2, as files carry them).
const LANGUAGES = { eng: 'English', fre: 'French', fra: 'French', ger: 'German', deu: 'German', spa: 'Spanish', ita: 'Italian', jpn: 'Japanese', por: 'Portuguese', dut: 'Dutch' }
// The Details panel is for people with "Advanced" on (read by the app as it starts): on for the run, then as it was.
const advancedBefore = me.advanced
await api('/me', { method: 'PATCH', body: JSON.stringify({ advanced: true }) })
// Who's watching? lists the family but whoever is in; the keypad is checked when one of them has a PIN.
const others = await api('/me/profiles').then((family) => family.filter((p) => p.id !== me.id).sort((a, b) => Number(b.holder) - Number(a.holder)), () => [])
const canSwitch = others.length > 0
const pinProfile = others.find((p) => p.has_pin)
// Playing changes the movie's place: put it back afterwards, on a real server too.
const before = await api(`/items/${movie.id}`)
console.log(`• on ${SERVER}: movie “${movie.title}”, show “${show.title}” (${season.title})`)

async function restore() {
  await api(`/playlists/${scratch.id}`, { method: 'DELETE' }).catch(() => {})
  if (radioLibrary) await api(`/libraries/${radioLibrary.id}`, { method: 'DELETE' }).catch(() => {})
  await api('/me', { method: 'PATCH', body: JSON.stringify({ advanced: advancedBefore }) })
  const favorites = await api('/playlists/builtin/favorites')
  const kept = favorites.entries.filter((e) => e.item_id === movie.id && !favoriteBefore)
  if (kept.length) await api(`/playlists/${favorites.id}/items`, { method: 'DELETE', body: JSON.stringify({ entry_ids: kept.map((e) => e.entry_id) }) })
  for (const was of [before, episodeBefore]) {
    const path = `/items/${was.id}`
    await api(`${path}/progress`, { method: 'PUT', body: JSON.stringify({ position: was.position, duration: was.duration ?? 1 }) })
    const now = await api(path)
    if (was.watched !== now.watched) await api(`${path}/watched`, { method: was.watched ? 'PUT' : 'DELETE' })
  }
}

const favoriteBefore = (await api('/playlists/builtin/favorites')).entries.some((e) => e.item_id === movie.id)
// A playlist for this run, holding the movie (deleted at the end), shown in the sidebar.
const scratch = await api('/playlists', { method: 'POST', body: JSON.stringify({ name: `TV e2e ${Date.now()}` }) })
await api(`/playlists/${scratch.id}/items`, { method: 'POST', body: JSON.stringify({ item_ids: [movie.id] }) })

// Radio: a Radio library for this run (deleted at the end) with a station streaming the runner's tone
// (E2E_RADIO_URL, the fake station run.mjs starts); without it the station steps are skipped.
const radioUrl = process.env.E2E_RADIO_URL
const radioLibrary = radioUrl ? await api('/libraries', { method: 'POST', body: JSON.stringify({ name: `TV radio ${Date.now()}`, kind: 'radio' }) }) : null
if (radioLibrary) await api(`/libraries/${radioLibrary.id}/stations`, { method: 'POST', body: JSON.stringify({ name: 'E2E Jazz', url: `${radioUrl}/live`, country: 'France', genres: ['jazz', 'smooth jazz'] }) })

const tv = await launch({ app: APPLETV_APP, out: OUT })
const { see, press, remote, shot, gone } = tv
/** Menu until Home: Back goes up a page at a time (a title to its parent, then its library, then Home). */
async function toHome() {
  for (let i = 0; i < 6; i++) {
    if (await tv.find('Continue watching', { ms: 1500 }).then(() => true, () => false)) return
    await remote('menu')
  }
  await see('Continue watching')
}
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

  // Holding select on a tile opens its menu, as the web's long press.
  await tv.hold(movie.title)
  await see('Add to playlist…', { button: true })
  await see(before.watched ? 'Mark unwatched' : 'Mark watched', { button: true })
  await see(favoriteBefore ? 'Remove from Favorites' : 'Add to Favorites', { button: true })
  await shot('tile-menu')
  await remote('menu')
  await gone('Add to playlist…')
  step('the tile’s menu')

  // Media info, the menu's last entry: what the movie is, then its file; Menu closes it.
  await tv.hold(movie.title)
  await press('Media info')
  await see('Media info')
  await see('File', { partial: true })
  await shot('media-info')
  await remote('menu')
  await gone('Media info')
  step('Media info')

  // A movie's page: the web's actions in its order, focus on Play.
  await press(movie.title)
  await see('Back')
  const play = before.position > 0 && !before.watched ? 'Resume from' : 'Play'
  const actions = [play, before.watched ? 'Mark unwatched' : 'Mark watched', favoriteBefore ? 'In your Favorites' : 'Add to Favorites', 'Save for later', 'More actions']
  const rects = await Promise.all(actions.map((label) => tv.find(label, { button: true, partial: label === 'Resume from' }).then(tv.rect)))
  for (let i = 1; i < rects.length; i++) {
    const [a, b] = [rects[i - 1], rects[i]]
    if (!(b.y > a.y + a.height / 2 || (Math.abs(b.y - a.y) < a.height / 2 && b.x > a.x))) throw new Error(`actions out of the web's order: ${actions.join(', ')}`)
  }
  if (!(await tv.isFocused(await tv.find(play, { button: true, partial: play === 'Resume from' })))) throw new Error('the title page does not start on Play')
  step(`actions in order: ${actions.join(' · ')}`)
  await see('Details')
  if (movieFile) await see(movieFile.file_name, { partial: true })
  await shot('movie')
  // Mark watched, and back.
  if (!before.watched) {
    await press('Mark watched')
    await see('Mark unwatched', { button: true })
    await see('Watched')
    if (!(await api(`/items/${movie.id}`)).watched) throw new Error('Mark watched did not reach the server')
    await press('Mark unwatched')
    await see('Mark watched', { button: true })
    step('marked watched, then unwatched')
  }
  // Favorite on, then off.
  if (!favoriteBefore) {
    await press('Add to Favorites')
    await see('In your Favorites', { button: true })
    if (!(await api('/playlists/builtin/favorites')).entries.some((e) => e.item_id === movie.id)) throw new Error('Favorite did not reach the server')
    await press('In your Favorites')
    await see('Add to Favorites', { button: true })
    step('Favorite on and off')
  }
  // The header's ⋯ menu.
  await press('More actions')
  await see('Add to playlist…', { button: true })
  await remote('menu')
  await gone('Add to playlist…')
  // Watch trailer: the server prepares it, the app plays it in its own player; Menu comes back.
  if (before.trailer) {
    await press('Watch trailer')
    await see(`${movie.title} ·`, { partial: true })
    await remote('menu')
    await see('More actions', { button: true })
    step('Watch trailer opens its player, Menu comes back')
  } else step('no trailer for this movie: no Watch trailer button, as on the web')
  // Cast & crew: a person's page.
  if (movieCast.length) {
    await see('Cast & crew')
    await press(credit.name)
    await see(`In ${person.credits.length} title${person.credits.length === 1 ? '' : 's'} on this server`)
    await shot('person')
    await remote('menu')
    await see('More actions', { button: true })
    step(`Cast & crew → ${credit.name}`)
  }

  // The player: the web's controls, Play focused; paused, its panels; Back keeps the place.
  // (The fixture's movie lasts 10 s: at its end the player closes on its own, and it counts as watched.)
  await press('Play')
  await see('Close player', { button: true })
  if (!(await tv.isFocused(await tv.find('Pause', { button: true })))) throw new Error('the player does not open on Play/Pause')
  await remote('playpause')
  await see('Play', { button: true })
  for (const label of ['Stream info', 'Back 10 seconds', 'Forward 30 seconds', 'Settings']) await see(label, { button: true })
  await see('Time left')
  await see('Ends at', { partial: true })
  await see(movie.title)
  step('controls: Close, Stream info, ⟲ 10, Play, ⟳ 30, Settings, time left, Ends at')
  await shot('player')
  // Settings: audio (language names, never codes), subtitles, their size, quality.
  await press('Settings')
  for (const label of ['Subtitles', 'Subtitle size', 'Quality', 'Off', 'Medium', 'Original']) await see(label)
  if (movieAudio.length > 1) {
    await see('Audio')
    for (const name of movieAudio.map((a) => LANGUAGES[a.language]).filter(Boolean)) await see(name, { partial: true })
    for (const code of movieAudio.map((a) => a.language).filter((l) => l && l !== 'und')) await gone(code, 1000)
    step(`audio tracks named ${movieAudio.map((a) => LANGUAGES[a.language] ?? a.language).join(', ')}`)
  } else step('one audio track: no Audio group (as on the web)')
  await shot('player-settings')
  await remote('menu')
  await gone('Subtitle size')
  // Find subtitles…: the settings close and the OpenSubtitles search opens (nothing is added); Menu closes it.
  await press('Settings')
  await press('Find subtitles…')
  await see('Search again', { button: true })
  await see('Language', { button: true, partial: true })
  await shot('player-find-subtitles')
  await remote('menu')
  await gone('Search again')
  step('Find subtitles… opens the search')
  // Stream info: how it plays.
  await remote('up')
  await press('Stream info')
  await see('Playback')
  await see('Container')
  await remote('menu')
  await gone('Container')
  step('Settings and Stream info panels')
  // Hidden after 5 s paused: the pause screen.
  await wait(6000)
  await see('Paused')
  await gone('Close player', 2000)
  step('controls hide; paused, the pause screen shows')
  // Play a few seconds, then Back saves the place.
  await remote('playpause')
  await wait(3000)
  await remote('menu')
  await see('Resume from', { partial: true })
  const detail = await api(`/items/${movie.id}`)
  if (!(detail.position > before.position)) throw new Error(`progress not saved: ${detail.position}`)
  step(`progress saved at ${detail.position}s`)
  // Seeking with the remote, controls hidden: two clicks left go 20 s back (applied 800 ms later).
  await press('Resume from', { partial: true })
  await see('Close player', { button: true })
  await gone('Close player', 8000)
  await remote('left')
  await remote('left')
  await wait(1500)
  await remote('menu')
  await see('Resume from', { partial: true })
  const sought = await api(`/items/${movie.id}`)
  if (!(sought.position < detail.position)) throw new Error(`the remote's left clicks did not seek back: ${detail.position}s → ${sought.position}s`)
  step(`remote seek back: ${detail.position}s → ${sought.position}s`)
  await remote('menu')
  await toHome()

  // An episode in the player: Episodes lists the season, the one playing marked; Next episode when there is one.
  await tv.openUrl(`lithium://title/s-${encodeURIComponent(serverKey)}-${episode.id}`)
  const resumeEpisode = episodeBefore.position > 0 && !episodeBefore.watched
  await press(resumeEpisode ? 'Resume from' : 'Play', { partial: resumeEpisode })
  await see('Close player', { button: true })
  await remote('playpause')
  await see('Episodes', { button: true })
  if (episodes.length > 1 && episodes.at(-1).id !== episode.id) await see('Next episode', { button: true })
  await press('Episodes')
  await see('Playing', { partial: true })
  await shot('player-episodes')
  await remote('menu')
  await gone('Playing', 3000).catch(() => {})
  await remote('menu')
  step('episode player: Episodes and Next episode')
  await remote('menu')
  await toHome()

  // A show: its next episode, seasons, then episodes and one of them.
  await press(show.title)
  await see('Seasons')
  await see('Play S', { partial: true, button: true })
  await press(season.title)
  await see('Episodes')
  await see(`Play ${episode.title}`, { button: true })
  await shot('season')
  await press(episode.title)
  await see(`Episode ${episode.index_number}`, { partial: true })
  await see('Play', { button: true })
  step(`${show.title} → ${season.title} → ${episode.title}`)
  // Back goes up, whatever the way in: the episode to its season, the season to its show.
  await remote('menu')
  await see(`Play ${episode.title}`, { button: true })
  await remote('menu')
  await see('Seasons')
  step('Back goes up: episode → season → show')
  await toHome()

  // An album: its tracks, and a track's menu.
  if (album && track) {
    await tv.openUrl(`lithium://title/s-${encodeURIComponent(serverKey)}-${album.id}`)
    await see('Tracks')
    await see('Shuffle', { button: true })
    await tv.hold(`Play ${track.title}`)
    await see('Play next', { button: true })
    await see('Add to queue', { button: true })
    await shot('album')
    await remote('menu')
    await gone('Play next')
    step(`${album.title}: tracks and a track's menu`)

    // Music: Play plays the album in the bar along the bottom; its title opens the full player, Play focused.
    await press('Play')
    await see(`Pause ${track.title}`, { button: true, ms: 30000 })
    step('the music bar plays the album')
    await press(track.title)
    await see('Now playing')
    // The focus on Play/Pause (its label: Pause, Play or Loading, then the song), in the full player or the bar.
    const playFocused = async (title) =>
      (await tv.wd('POST', `/session/${tv.session()}/elements`, { using: '-ios predicate string', value: `focused == 1 AND label ENDSWITH ${JSON.stringify(title)} AND (label BEGINSWITH 'Pause' OR label BEGINSWITH 'Play' OR label BEGINSWITH 'Loading')` })).length > 0
    if (!(await playFocused(track.title))) throw new Error('the full player does not open on Play')
    await shot('now-playing')
    step('the full player opens with Play focused')
    if (tracks[1]) {
      // Next track: right of Play.
      await remote('right')
      await remote('select')
      await see(`Pause ${tracks[1].title}`, { button: true, ms: 30000 })
      step(`Next → ${tracks[1].title}`)
      if (nextLyrics?.synced?.length || nextLyrics?.plain) {
        await press('Lyrics')
        await see(nextLyrics.synced?.find((l) => l.text)?.text ?? 'Lyrics', { partial: true })
        await shot('now-playing-lyrics')
        step('the lyrics panel')
      } else step('no lyrics for this song: the Lyrics button stays away, as on the web')
    }
    // Holding Down puts the full player away; the music goes on in the bar.
    const playing = tracks[1]?.title ?? track.title
    await tv.holdRemote('down')
    await gone('Now playing')
    if (await playFocused(playing)) throw new Error('holding Down in the full player also focused the bar')
    step('holding Down closes the full player')
    // From the page, focus up among the tracks, held Down lands on the bar's Play/Pause and stays there
    // (the held arrow's own moves don't carry it off), every time.
    for (let i = 0; i < 3; i++) {
      await remote('up')
      await remote('up')
      if (await playFocused(playing)) throw new Error('the focus did not leave the music bar')
      await tv.holdRemote('down', 1 + i)
      if (!(await playFocused(playing))) {
        await shot('hold-down-failed')
        throw new Error(`holding Down (${1 + i} s) did not leave the focus on the bar's Play/Pause`)
      }
    }
    step('holding Down from the page focuses the bar’s Play/Pause, held 1, 2 and 3 s')
    // Holding Right opens the queue: a panel along the right edge, full height, wider than the video's Settings.
    await remote('up')
    await tv.holdRemote('right')
    await see('Clear up next', { button: true })
    // Its buttons sit in the screen's right part (centered, as before, they reached past the middle).
    const clear = await tv.rect(await tv.find('Clear up next', { button: true }))
    const screen = await tv.wd('GET', `/session/${tv.session()}/window/rect`)
    if (clear.x + clear.width < screen.width * 0.85) throw new Error(`the queue isn't along the right edge: Clear up next at ${JSON.stringify(clear)} on ${screen.width}`)
    await shot('queue-held-right')
    await remote('menu')
    await gone('Clear up next')
    step('holding Right opens the queue along the right edge')
    // Holding Left goes to the sidebar, at its first item (Home).
    await tv.holdRemote('left')
    const home = await tv.find('Home', { button: true })
    if (!(await tv.isFocused(home))) throw new Error('holding Left did not focus the sidebar’s Home')
    step('holding Left focuses the sidebar’s Home')
    // Menu also puts the full player away.
    await press(playing)
    await see('Now playing')
    await remote('menu')
    await gone('Now playing')
    // The queue sheet: its songs, each with Move up, Move down and Remove.
    await press('Queue')
    await see('Clear up next', { button: true })
    const last = tracks.at(-1)
    await see(`Move ${last.title} up`, { button: true })
    await see(`Remove ${last.title}`, { button: true })
    await shot('queue')
    if (tracks.length > 2) {
      await press(`Move ${last.title} up`)
      await see(`${last.title} moved to ${tracks.length - 1} of ${tracks.length}.`)
      step('the queue sheet moves a song up')
    } else step('the queue sheet')
    await remote('menu')
    await gone('Clear up next')
    // Stop: the bar slides away.
    await press('Stop and close the player')
    await gone('Stop and close the player')
    step('Stop closes the music bar')
    await remote('menu')
    await toHome()
  }

  // Start radio from a music tile's menu: the bar says "Radio · <title>", without shuffle or repeat.
  if (music) {
    const [seed] = (await api(`/libraries/${music.id}/items?limit=1`)).items
    await press(music.name)
    await tv.hold(seed.title)
    await press('Start radio')
    await see(`Radio · ${seed.title}`, { ms: 30000 })
    await see('Queue', { button: true })
    await gone('Shuffle the queue')
    await shot('music-radio')
    step(`a radio from ${seed.title} plays in the bar`)
    await press('Stop and close the player')
    await gone('Stop and close the player')
    await remote('menu')
    await toHome()
  }

  // A radio station: its square tile plays it live in the bar (LIVE, its country and genres, Next station); Stop ends it.
  if (radioLibrary) {
    await press(radioLibrary.name)
    await see('1 station')
    await press('Play E2E Jazz')
    await see('Pause E2E Jazz', { button: true, ms: 30000 })
    await see('Live')
    await see('France · jazz · smooth jazz')
    await see('Next station', { button: true })
    await gone('Queue')
    await shot('station')
    step('a station plays live in the bar')
    await press('Stop and close the player')
    await gone('Stop and close the player')
    await remote('menu')
    await toHome()
  } else step('skipped the radio station: no fake station (E2E_RADIO_URL)')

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
  await toHome()

  // A person's page by its address (and from the movie's cast above, when it has one).
  if (!person) step('skipped the person pages: no cast or crew on this server (no TMDB metadata)')
  else {
  await tv.openUrl(`lithium://people/${encodeURIComponent(serverKey)}/${person.id}`)
  await see(person.name)
  await see(`In ${person.credits.length} title${person.credits.length === 1 ? '' : 's'} on this server`)
  await see(person.credits[0].item.title, { button: true })
  await remote('menu')
  await toHome()
  }

  // A provider's title no library has (TVmaze answers without a key): what it is, to request it.
  const outside = await fetch('https://api.tvmaze.com/shows/1').then((r) => r.ok, () => false)
  if (outside && !(await api('/items/lookup?tvmaze=1')).length) {
    await tv.openUrl('lithium://title/tvmaze-1')
    await see('Not in your libraries yet', { ms: 30000 })
    if (me.requests !== 'none') await see('Request to add', { button: true })
    await shot('not-here')
    await remote('menu')
    await toHome()
    step('a title not here')
  } else step('skipped the title not here: TVmaze is out of reach (or the server has it)')
  // Search: the field comes first; a fixture title is found in the libraries, then opened.
  await press('Search')
  await see('Search every library')
  await tv.type('Search every library', movie.title)
  await see('In your libraries', { ms: 30000 })
  await press(movie.title)
  await see('More actions', { button: true })
  await shot('search')
  await remote('menu')
  await remote('menu')
  await toHome()
  step(`search found ${movie.title}`)

  // Speak a command: holding Siri dictates into its field (typed here); a player command answers at once.
  await press('Speak a command')
  await see('A command')
  await tv.type('A command', 'pause')
  await see('Paused')
  await shot('voice')
  await remote('menu')
  await toHome()
  step('a spoken command')
  // Holding Play/Pause opens Search, from anywhere but the player and Search.
  await tv.wd('POST', `/session/${tv.session()}/execute/sync`, { script: 'mobile: pressButton', args: [{ name: 'playpause', durationSeconds: 1.5 }] })
  await see('Search every library')
  await remote('menu')
  await toHome()
  step('holding Play/Pause opens Search')
  // The TV reports itself to the person's other apps, and obeys them (here, the API's session).
  const tvApp = (await api('/apps')).find((a) => a.mine && !a.this_app && a.report?.platform === 'tv')
  if (!tvApp) throw new Error('the TV app is not among the person’s open apps')
  const opened = await api(`/apps/${tvApp.id}/command`, { method: 'POST', body: JSON.stringify({ type: 'navigate', path: '/search' }) })
  if (!opened.ok) throw new Error(`the TV didn’t open Search: ${opened.message}`)
  await see('Search every library')
  const paused = await api(`/apps/${tvApp.id}/command`, { method: 'POST', body: JSON.stringify({ type: 'player', command: 'pause' }) })
  if (paused.ok || paused.message !== 'Nothing is playing') throw new Error(`pause with nothing playing answered: ${paused.message}`)
  await remote('menu')
  step('another app opens a page on the TV, and hears back')
  // Your other apps: none open but the TV (the API's session doesn't report), so it says how to open one.
  await tv.openUrl('lithium://apps')
  await see('Your other apps')
  await see('No other app is open', { partial: true })
  await shot('apps')
  await remote('menu')
  await toHome()
  step('Your other apps')

  // Discover, Calendar, Requests, Playlists: each opens with the focus on its content (or its first control).
  await press('Discover')
  await see('What’s popular, best rated and new', { partial: true })
  await see('Movies', { button: true })
  await see('Music', { button: true })
  if (!(await tv.focusedRect())) throw new Error('nothing focused on Discover')
  await shot('discover')
  await press('Shows')
  await remote('menu')
  step('Discover with its kinds')
  await press('Calendar')
  await see('This week', { button: true })
  await see('Only my libraries')
  if (!(await tv.focusedRect())) throw new Error('nothing focused on the Calendar')
  await shot('calendar')
  await remote('menu')
  step('the Calendar’s week')
  if (me.requests !== 'none' || ['owner', 'admin'].includes(me.role)) {
    await press('Requests')
    await see('What you asked for')
    await see('Movies', { button: true })
    await shot('requests')
    await remote('menu')
    step('Requests')
  }
  // Playlists: a list made for this run, opened from the grid; Play opens what it holds.
  await tv.openUrl('lithium://playlists')
  await see('Your playlists, and the ones people share with you.')
  await see(scratch.name, { button: true })
  await shot('playlists')
  await press(scratch.name)
  await see('Play', { button: true })
  await see(`Play from here: ${movie.title}`, { button: true })
  await shot('playlist')
  // Its "⋯": Share… lists who has it (the owner), Edit details… its name; both cancelled.
  await press('More actions')
  await see('Edit details…', { button: true })
  await press('Share…')
  await see(`Share ${scratch.name}`)
  await see('Owner')
  await shot('playlist-share')
  await press('Close')
  await gone(`Share ${scratch.name}`)
  await press('More actions')
  await press('Edit details…')
  await see('Edit details')
  await see('Description', { partial: true })
  await press('Cancel')
  await gone('Edit details')
  step('a playlist’s Share… and Edit details…')
  // The movie (a video) plays in the player, through its title page.
  await press('Play')
  await see('Close player', { button: true, ms: 30000 })
  // Out: the player, the title page, the playlist, the grid.
  for (let i = 0; i < 4; i++) await remote('menu')
  await toHome()
  step('a playlist opens and plays')

  // The user menu, with no server administration.
  await press(menuLabel)
  await see('Settings', { button: true })
  await see('Declare an issue', { button: true })
  if (await tv.find('Servers you manage', { ms: 1000 }).then(() => true, () => false)) throw new Error('the TV app offers server administration')
  await shot('menu')

  // Profiles: focus on the first one; a PIN profile opens the keypad with focus on "1" (never entered).
  if (canSwitch) {
    await press('Switch profile')
    await see('Who’s watching?')
    const firstProfile = await tv.find(others[0].display_name, { button: true })
    await wait(800)
    if (!(await tv.isFocused(firstProfile))) throw new Error(`Who’s watching? did not focus ${others[0].display_name}`)
    await shot('profiles')
    step('Who’s watching? lands on the first profile')
    if (pinProfile) {
      await press(pinProfile.display_name)
      await see(`Enter ${pinProfile.display_name}’s PIN`)
      await wait(800)
      if (!(await tv.isFocused(await tv.find('1', { button: true })))) throw new Error('the PIN keypad did not focus “1”')
      await shot('profiles-pin')
      step('the PIN keypad lands on “1”')
      // Menu returns to the list, as Escape on the web.
      await remote('menu')
      await see('Who’s watching?')
    } else step('no profile with a PIN on this server: the keypad is not checked')
    await remote('menu')
    await see(menuLabel)
  } else step('no other profile on this account: Switch profile is not offered')

  // Settings: the web's sections, Agents & API too, no server administration.
  await press(menuLabel)
  await press('Settings')
  await see('Your account')
  for (const section of ['Account', 'Languages', 'Playback', 'Notifications', 'Appearance', 'Devices', 'Music apps', 'Agents & API', 'Servers']) await see(section, { button: true })
  await shot('settings')
  step('Settings with the web’s sections')
  // Notifications: the New titles filters; Music apps: the listening history.
  await press('Notifications')
  await press('New titles')
  for (const part of ['Every library', 'Genres to skip', 'What counts as new', 'New seasons']) await see(part, { partial: true })
  await shot('settings-new-titles')
  step('Notifications → New titles')
  await see('Where they go', { button: true })
  await see('Add a channel', { button: true })
  step('Notifications → Where they go')
  await press('Music apps')
  await press('Listening history')
  await see('ListenBrainz', { partial: true })
  await see('Last.fm', { partial: true })
  await shot('settings-listening-history')
  step('Music apps → Listening history')
  await press('Agents & API')
  await see('New token', { button: true })
  await see('Your tokens', { button: true })
  await shot('settings-agents')
  step('Agents & API')
  // The section links stack their pages: Menu walks back through them, then leaves Settings.
  await remote('menu')
  await see('Listening history', { button: true })
  for (let i = 0; i < 3; i++) await remote('menu')
  await see(menuLabel)

  // Customize the sidebar opens its dialog (web SidebarDialog), from the person menu; Menu closes it.
  await press(menuLabel)
  await press('Customize the sidebar')
  await see('Back to the usual order', { button: true })
  await shot('sidebar-dialog')
  await remote('menu')
  await gone('Back to the usual order')
  step('Customize the sidebar opens its dialog')

  // The navigation sound's switch (Appearance → Look and feel), turned off and on again.
  await press(menuLabel)
  await press('Settings')
  await press('Appearance')
  await press('Look and feel')
  await tv.focus('Navigation sound')
  const sound = await tv.find('Navigation sound', { button: true })
  const value = () => tv.wd('GET', `/session/${tv.session()}/element/${sound}/attribute/value`)
  const was = await value()
  await remote('select')
  await wait(600)
  if ((await value()) === was) throw new Error(`the navigation sound switch did not change (${was})`)
  await remote('select')
  await wait(600)
  if ((await value()) !== was) throw new Error('the navigation sound switch did not come back')
  await shot('appearance')
  step('navigation sound switch, off and on again')
  // Back to Settings, then out of it.
  await remote('menu')
  await remote('menu')
  await see(menuLabel)

  // Declare an issue: the web's form, cancelled (never sent: it would email the team).
  await press(menuLabel)
  await press('Declare an issue')
  await see('What happened?')
  await see('Include diagnostics', { button: true })
  await see('Sent to the Lithium team at lithium.stream.')
  await shot('feedback')
  await press('Cancel')
  await gone('What happened?')
  step('Declare an issue opens and cancels')

  // About {version}, then Sponsor and Share Lithium: QR codes for a phone (nothing opens or is paid).
  await press(menuLabel)
  await press(`About ${appVersion}`)
  await see('Beta · your media, your server.')
  await see('Your servers')
  await gone('Check for updates', 1000)
  await shot('about')
  await press('Sponsor Lithium')
  await see('How often')
  await press('Monthly')
  await see('Charged every month. Change or cancel it anytime on GitHub.')
  await see('Scan to continue on GitHub Sponsors', { partial: true })
  await shot('sponsor')
  await press('Close')
  await gone('How often')
  await press('Share Lithium')
  await see("Lithium's website", { partial: true })
  await shot('share')
  await press('Close')
  await remote('menu')
  await see(menuLabel)
  step('About, Sponsor Lithium and Share Lithium')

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
  // The Sign out card opens on its button (both are named Sign out).
  await press('Sign out')
  await remote('down')
  await remote('select')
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
