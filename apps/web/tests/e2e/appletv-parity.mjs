// Parity screenshots: each screen of the web UI in TV mode (Chrome, 1920×1080, as a TV shell on an app
// origin) beside the same screen of the Apple TV app in the simulator (4K, scaled to 1920×1080), written
// as side-by-side PNGs (web left, Apple TV right) into OUT, for a person to compare.
// Env: APP_URL (the web build), LITHIUM_URL, SERVER (host:port), USER_NAME, USER_PASSWORD, OUT, APPLETV_APP, APPLETV_UDID.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { apiAs, launch, step } from './lib/tvos.mjs'
import { shown } from './lib/pages.mjs'

const { APP_URL, LITHIUM_URL, SERVER, USER_NAME, USER_PASSWORD, OUT, APPLETV_APP } = process.env
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const api = apiAs(LITHIUM_URL, USER_NAME, USER_PASSWORD)
const library = (await api('/libraries')).find((l) => l.kind === 'movies')
const [movie] = (await api(`/libraries/${library.id}/items?limit=1`)).items
const credit = (await api(`/items/${movie.id}`)).credits?.[0]
const person = credit && (await api(`/people/${credit.person_id}`))
// Title pages of each kind: a show, its first season, an album.
const libraries = await api('/libraries')
const firstOf = async (kind) => {
  const library = libraries.find((l) => l.kind === kind)
  return library && (await api(`/libraries/${library.id}/items?limit=1`)).items[0]
}
const show = await firstOf('shows')
const [season] = show ? await api(`/items/${show.id}/children`) : []
let album = await firstOf('music')
if (album?.kind === 'artist') [album] = await api(`/items/${album.id}/children`)
// The album's songs, and the first one's lyrics when the server has them (the music screens).
const songs = album ? await api(`/items/${album.id}/children`) : []
const song = songs[0]
const lyrics = song && (await api(`/items/${song.id}/lyrics`).catch(() => null))
// Playing moves the movie's place: put back afterwards.
const movieDetail = await api(`/items/${movie.id}`)
const me = await api('/me')
// A playlist holding the movie, for its page on both (deleted at the end).
const scratch = await api('/playlists', { method: 'POST', body: JSON.stringify({ name: `Parity ${Date.now()}` }) })
await api(`/playlists/${scratch.id}/items`, { method: 'POST', body: JSON.stringify({ item_ids: [movie.id] }) })
async function restore() {
  await api(`/playlists/${scratch.id}`, { method: 'DELETE' }).catch(() => {})
  const path = `/items/${movie.id}`
  await api(`${path}/progress`, { method: 'PUT', body: JSON.stringify({ position: movieDetail.position, duration: movieDetail.duration ?? 1 }) })
  if ((await api(path)).watched !== movieDetail.watched) await api(`${path}/watched`, { method: movieDetail.watched ? 'PUT' : 'DELETE' })
  await api.close()
}
const { public_key: serverKey } = await fetch(`${LITHIUM_URL}/api/v1/health`).then((r) => r.json())
/** A title page by its address, on both. */
const titleScreen = (name, item) => ({
  name,
  web: async (page) => {
    await page.goto(`${APP_URL}/title/s-${encodeURIComponent(serverKey)}-${item.id}`)
    await page.getByRole('heading', { name: item.title, level: 1 }).waitFor()
  },
  tv: async (d) => {
    await d.openUrl(`lithium://title/s-${encodeURIComponent(serverKey)}-${item.id}`)
    await d.see(item.title)
    await d.see('More actions', { button: true })
  },
})
const personPath = person && `/people/${encodeURIComponent(serverKey)}/${person.id}`
/** Long enough for the focused tile to be featured (120 ms) and its backdrop to load and fade in. */
const SETTLE = 2500

// The screens, as the same steps in both: `web(page)` and `tv(driver)` bring each one up.
const screens = [
  {
    name: 'home',
    web: (page) => page.getByRole('heading', { name: library.name }).waitFor(),
    tv: (d) => d.see(library.name, { button: true }),
  },
  {
    // The rest of Home: scrolled to its end (the TV: the remote moving down to the last row).
    name: 'home-end',
    web: (page) => page.evaluate(() => document.scrollingElement.scrollTo(0, document.scrollingElement.scrollHeight)),
    tv: async (d) => {
      for (let i = 0; i < 12; i++) await d.remote('down')
    },
  },
  {
    name: 'library',
    web: async (page) => {
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: library.name }).click()
      await page.waitForURL(/\/libraries\//)
      await shown(page)
      await page.getByRole('heading', { name: library.name, level: 1 }).waitFor()
    },
    tv: async (d) => {
      await d.press(library.name)
      await d.see(`${library.stats.item_count.toLocaleString('en-US')} items`)
    },
  },
  {
    name: 'title',
    web: async (page) => {
      await page.getByRole('main').getByRole('link', { name: movie.title }).first().click()
      await page.getByRole('heading', { name: movie.title, level: 1 }).waitFor()
    },
    tv: async (d) => {
      await d.press(movie.title)
      await d.see('Play', { button: true })
    },
  },
  // The player, paused at once (the fixture's movie lasts 10 s) with its controls showing (5 s when paused).
  {
    name: 'player',
    web: async (page) => {
      await page.goto(`${APP_URL}/title/s-${encodeURIComponent(serverKey)}-${movie.id}`)
      await page.getByRole('main').getByRole('button', { name: /^(Play|Resume from)/ }).first().click()
      const player = page.locator('[data-player]')
      await player.getByRole('button', { name: 'Pause' }).waitFor()
      await page.keyboard.press('k')
      await player.getByRole('button', { name: 'Play', exact: true }).waitFor()
    },
    tv: async (d) => {
      await d.openUrl(`lithium://title/s-${encodeURIComponent(serverKey)}-${movie.id}`)
      // The web's run played it a second: Resume, else Play.
      const resume = await d.find('Resume from', { partial: true, button: true, ms: 3000 }).then(() => true, () => false)
      await d.press(resume ? 'Resume from' : 'Play', { partial: resume })
      await d.see('Close player', { button: true })
      await d.remote('playpause')
      await d.see('Settings', { button: true })
    },
  },
  {
    name: 'player-settings',
    web: async (page) => {
      await page.locator('[data-player]').getByRole('button', { name: 'Settings', exact: true }).click()
      await page.getByRole('heading', { name: 'Settings' }).waitFor()
    },
    tv: async (d) => {
      await d.press('Settings')
      await d.see('Subtitle size')
    },
  },
  // Out of the player (the panel, then the player) before the next screens.
  {
    name: null,
    web: async (page) => {
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
    },
    tv: async (d) => {
      await d.remote('menu')
      await d.remote('menu')
    },
  },
  ...[['title-show', show], ['title-season', season], ['title-album', album]].filter(([, item]) => item).map(([name, item]) => titleScreen(name, item)),
  // Music: the album plays (paused, to compare still frames): the bar along the bottom, the full-screen
  // player, its lyrics; then it stops.
  ...(song
    ? [
        {
          name: 'music-bar',
          web: async (page) => {
            await page.getByRole('main').getByRole('button', { name: 'Play', exact: true }).first().click()
            const bar = page.getByRole('region', { name: `Now playing: ${song.title}` })
            await bar.getByRole('button', { name: `Pause ${song.title}` }).click()
            await bar.getByRole('button', { name: `Play ${song.title}` }).waitFor()
          },
          tv: async (d) => {
            await d.press('Play')
            await d.see(`Pause ${song.title}`, { button: true, ms: 30000 })
            await d.remote('playpause')
            await d.see(`Play ${song.title}`, { button: true })
          },
        },
        {
          name: 'now-playing',
          web: async (page) => {
            await page.getByRole('region', { name: `Now playing: ${song.title}` }).getByRole('button', { name: song.title, exact: true }).click()
            await page.getByRole('dialog').getByRole('heading', { name: song.title }).waitFor()
          },
          tv: async (d) => {
            await d.press(song.title)
            await d.see('Now playing')
          },
        },
        ...(lyrics?.synced?.length || lyrics?.plain
          ? [
              {
                name: 'now-playing-lyrics',
                web: async (page) => {
                  await page.getByRole('dialog').getByRole('button', { name: 'Lyrics' }).click()
                  await page.getByRole('dialog').getByLabel('Lyrics').last().waitFor()
                },
                tv: async (d) => {
                  await d.press('Lyrics')
                  await d.see('Lyrics')
                },
              },
            ]
          : []),
        // Stopped: the full player put away, then the bar's Stop.
        {
          name: null,
          web: async (page) => {
            await page.keyboard.press('Escape')
            await page.getByRole('region', { name: `Now playing: ${song.title}` }).getByRole('button', { name: 'Stop and close the player' }).click()
          },
          tv: async (d) => {
            await d.remote('menu')
            await d.press('Stop and close the player')
            await d.gone('Stop and close the player')
          },
        },
      ]
    : []),
  // The Explore pages, by their address on both.
  ...[
    ['search', 'Search every library'],
    ['discover', 'Discover'],
    ['calendar', 'Calendar'],
    ['requests', 'Requests'],
  ].map(([name, heading]) => ({
    name,
    web: async (page) => {
      await page.goto(`${APP_URL}/${name}`)
      if (name === 'search') await page.getByRole('searchbox').waitFor()
      else await page.getByRole('heading', { name: heading, level: 1 }).waitFor()
    },
    tv: async (d) => {
      await d.openUrl(`lithium://${name}`)
      await d.see(heading)
    },
  })),
  {
    name: 'playlists',
    web: async (page) => {
      await page.goto(`${APP_URL}/playlists`)
      await page.getByRole('heading', { name: 'Playlists', level: 1 }).waitFor()
    },
    tv: async (d) => {
      await d.openUrl('lithium://playlists')
      await d.see('Your playlists, and the ones people share with you.')
    },
  },
  {
    name: 'playlist',
    web: async (page) => {
      await page.goto(`${APP_URL}/playlists/${encodeURIComponent(serverKey)}/${scratch.id}`)
      await page.getByRole('heading', { name: scratch.name, level: 1 }).waitFor()
    },
    tv: async (d) => {
      await d.openUrl(`lithium://playlists/${scratch.id}`)
      await d.see(scratch.name)
    },
  },
  // Settings: Account, Appearance (its first card open), Who's watching?, and the issue form (cancelled, never sent).
  {
    name: 'settings',
    web: async (page) => {
      await page.goto(`${APP_URL}/settings`)
      await page.getByRole('heading', { name: 'Your account' }).waitFor()
    },
    tv: async (d) => {
      await d.openUrl('lithium://settings')
      await d.see('Your account')
    },
  },
  {
    name: 'appearance',
    web: async (page) => {
      await page.goto(`${APP_URL}/settings/appearance`)
      await page.getByRole('button', { name: /^Look and feel/ }).click()
      await page.getByText('Navigation sound').waitFor()
    },
    tv: async (d) => {
      await d.openUrl('lithium://settings/appearance')
      await d.press('Look and feel')
      await d.see('Navigation sound')
    },
  },
  {
    name: 'profiles',
    web: async (page) => {
      await page.goto(`${APP_URL}/profiles`)
      await page.getByRole('heading', { name: 'Who’s watching?' }).waitFor()
    },
    tv: async (d) => {
      await d.openUrl('lithium://profiles')
      await d.see('Who’s watching?')
    },
  },
  {
    name: 'feedback',
    web: async (page) => {
      await page.goto(`${APP_URL}/`)
      await page.getByRole('button', { name: /: profile, settings and servers$/ }).click()
      await page.getByRole('menuitem', { name: 'Declare an issue' }).click()
      await page.getByRole('dialog').getByText('What happened?').waitFor()
    },
    tv: async (d) => {
      await d.openUrl('lithium://')
      await d.press(`${me.display_name}: profile, settings and servers`)
      await d.press('Declare an issue')
      await d.see('What happened?')
    },
  },
  {
    name: null,
    web: async (page) => {
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
      await page.getByRole('dialog').waitFor({ state: 'detached' })
    },
    tv: async (d) => {
      await d.press('Cancel')
      await d.gone('What happened?')
    },
  },
  ...(person
    ? [
        {
          name: 'person',
          web: async (page) => {
            await page.goto(`${APP_URL}${personPath}`)
            await page.getByRole('heading', { name: person.name, level: 1 }).waitFor()
          },
          tv: async (d) => {
            await d.openUrl(`lithium:/${personPath}`)
            await d.see(person.name)
          },
        },
      ]
    : []),
]

step('the web UI in TV mode')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
// Signed in already (a device token, as the TV shells keep it): the welcome screen would find other servers on this network.
const login = await fetch(`${LITHIUM_URL}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: USER_NAME, password: USER_PASSWORD, device_name: 'parity' }) }).then((r) => r.json())
const health = await fetch(`${LITHIUM_URL}/api/v1/health`).then((r) => r.json())
await context.addInitScript(
  ([entry]) => {
    window.lithiumShell = { platform: 'tizen', tv: true }
    if (!localStorage.getItem('lithium-servers')) localStorage.setItem('lithium-servers', JSON.stringify([entry]))
  },
  [{ key: health.public_key, url: LITHIUM_URL, name: health.server_name, token: login.token, user: null }],
)
const page = await context.newPage()
page.on('pageerror', (e) => console.error('page error:', e.message))
try {
await page.goto(`${APP_URL}/`)
for (const screen of screens) {
  await screen.web(page)
  if (!screen.name) continue
  // The pointer out of the way: it would feature what it rests on.
  await page.mouse.move(1919, 1079)
  await wait(SETTLE)
  await page.screenshot({ path: `${OUT}/web-${screen.name}.png` })
  step(`web: ${screen.name}`)
}
} catch (e) {
  console.error('✗ web:', e.message)
  await page.screenshot({ path: `${OUT}/web-failure.png` }).catch(() => {})
  await restore().catch(() => {})
  process.exit(1)
}
await browser.close()

step('the Apple TV app')
const tv = await launch({ app: APPLETV_APP, out: OUT })
let failed = false
try {
  await tv.start()
  await tv.signIn(SERVER, USER_NAME, USER_PASSWORD)
  for (const screen of screens) {
    await screen.tv(tv)
    if (!screen.name) continue
    await wait(SETTLE)
    writeFileSync(`${OUT}/tv-${screen.name}-4k.png`, await tv.screenshot())
    execFileSync('magick', [`${OUT}/tv-${screen.name}-4k.png`, '-resize', '1920x1080', `${OUT}/tv-${screen.name}.png`])
    execFileSync('magick', [`${OUT}/web-${screen.name}.png`, `${OUT}/tv-${screen.name}.png`, '+append', `${OUT}/parity-${screen.name}.png`])
    step(`parity-${screen.name}.png`)
  }
  console.log('✓ parity screenshots written')
} catch (e) {
  failed = true
  console.error('✗', e.message)
  await tv.shot('failure').catch(() => {})
} finally {
  await tv.close()
  await restore().catch((e) => console.error('✗ could not restore the movie’s progress:', e.message))
}
process.exit(failed ? 1 : 0)
