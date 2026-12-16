import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { CAR_ROOT, carId, carItem, type CarNode, carNumber, carRef, unwrap } from '@lithium/core'
import { shell } from './connection'
import { sizedSrc } from './image'
import { currentNow } from './mediaSession'
import { playableOf, playNow, playRadio, queue, shuffleQueue, toEntries, unshuffleQueue } from './queue'
import { absolute, activeKey, api, entry } from './servers'

/**
 * CarPlay and Android Auto: the phone apps' car screen lists what this answers, from the active
 * server, and plays what the driver picks through the same queue as the app (its lock-screen and
 * car controls come from `mediaSession.ts`). Native side: `CarPlugin` (Android, with its
 * `CarBrowserService`) and `CarPlaySceneDelegate`, in `SceneDelegate.swift` (iOS).
 */

/** How the native side talks to this page: asks for a node's children, and to play one. */
export type CarPort = {
  onChildren: (listener: (ask: { request: string; parent: string }) => void) => void
  /** A `request` wants an answer, once it plays or can't. */
  onPlay: (listener: (ask: { id: string; request?: string }) => void) => void
  /** `server`: where the covers come from, and the token that opens them. */
  answer: (request: string, items: CarNode[], error?: string, server?: { origin: string; token: string }) => void
  /** The player's Shuffle button: on, off, or none (a radio, a single title). */
  player: (state: { shuffled: boolean | null }) => void
}

/** What the Shuffle button sends as its pick. */
const SHUFFLE = 'shuffle'

/** A cover's width in a car's list (px): CarPlay draws them small. */
const COVER = 240

/** The most titles a list sends to the car (car screens cap their lists anyway). */
const MOST = 200

/** The lists under `parent` on `server`. */
export async function carChildren(server: string, parent: string): Promise<CarNode[]> {
  const client = api(server)
  const art = (path: string) => absolute(sizedSrc(path, COVER, 1), server)
  const libraries = async (kind: string) => (await unwrap(client.GET('/api/v1/libraries'))).filter((l) => l.kind === kind)
  const itemsOf = async (library: number) => (await unwrap(client.GET('/api/v1/libraries/{id}/items', { params: { path: { id: library }, query: { limit: MOST } } }))).items
  switch (parent) {
    case 'root':
      return CAR_ROOT
    case 'recent': {
      const home = await unwrap(client.GET('/api/v1/home', { params: { query: { sections: 'listened', limit: 40 } } }))
      return home.listened.map((t) => carItem(t.item, art))
    }
    case 'playlists':
      // Later holds films and shows: nothing for a car.
      return (await unwrap(client.GET('/api/v1/playlists')))
        .filter((p) => p.kind !== 'later' && p.item_count > 0)
        .map((p) => ({ id: carId('playlist', p.id), title: p.name, subtitle: `${p.item_count} ${p.item_count === 1 ? 'title' : 'titles'}`, browsable: false, playable: true }))
    case 'artists': {
      const lists = await Promise.all((await libraries('music')).map((l) => itemsOf(l.id)))
      return lists.flat().sort((a, b) => (a.sort_title ?? a.title).localeCompare(b.sort_title ?? b.title)).slice(0, MOST).map((i) => carItem(i, art))
    }
    case 'radios': {
      const [suggested, lists] = await Promise.all([unwrap(client.GET('/api/v1/radio/suggested')).catch(() => []), Promise.all((await libraries('radio')).map((l) => itemsOf(l.id)))])
      return [
        ...suggested.map((r) => ({ id: carId('suggested', r.key), title: r.title, subtitle: 'Made for you', browsable: false, playable: true })),
        ...lists.flat().map((i) => carItem(i, art)),
      ]
    }
  }
  const artist = carNumber(parent, 'artist')
  if (artist == null) return []
  const albums = await unwrap(client.GET('/api/v1/items/{id}/children', { params: { path: { id: artist } } }))
  return albums.map((i) => carItem(i, art))
}

/** Plays node `id` on `server`; false when it has nothing to play. */
export async function carPlay(server: string, id: string): Promise<boolean> {
  const client = api(server)
  const ref = carRef(id)
  const n = Number(ref?.key)
  switch (ref?.kind) {
    case 'album':
    case 'artist': {
      const songs = await playableOf(server, { item: n })
      playNow(songs)
      return songs.length > 0
    }
    case 'playlist': {
      const songs = toEntries(server, await unwrap(client.GET('/api/v1/playlists/{id}/playable', { params: { path: { id: n } } })))
      playNow(songs)
      return songs.length > 0
    }
    case 'station': {
      const station = await unwrap(client.GET('/api/v1/items/{id}', { params: { path: { id: n } } }))
      playNow(toEntries(server, [station]))
      return true
    }
    case 'mix': {
      const mix = await unwrap(client.GET('/api/v1/items/{id}', { params: { path: { id: n } } }))
      return playRadio(server, { mix: n }, mix.title)
    }
    case 'suggested': {
      const radio = (await unwrap(client.GET('/api/v1/radio/suggested'))).find((r) => r.key === ref.key)
      return !!radio && (await playRadio(server, { suggested: radio.key }, radio.title))
    }
    default:
      return false
  }
}

/** Waits for the sound (8 s at most): a Now Playing that CarPlay opens before it stays empty. */
async function started() {
  for (let i = 0; i < 32; i++) {
    // Waits first: what played before the pick is still there until the next render.
    await new Promise((r) => setTimeout(r, 250))
    const now = currentNow()
    if (now?.playing?.() && now.position > 0) return
  }
}

const SIGNED_OUT = 'Sign in to a server in Lithium on your phone.'

/** Answers the car through `port`, from whichever server is active when it asks. */
export function connectCar(port: CarPort) {
  port.onChildren(({ request, parent }) => {
    const server = activeKey()
    if (!server) return port.answer(request, [], SIGNED_OUT)
    const { url, token } = entry(server) ?? {}
    carChildren(server, parent).then(
      (items) => port.answer(request, items, undefined, url && token ? { origin: url, token } : undefined),
      (e: Error) => port.answer(request, [], e.message),
    )
  })
  port.onPlay(({ id, request }) => {
    if (id === SHUFFLE) return queue.get()?.original ? unshuffleQueue() : shuffleQueue()
    const answer = (error?: string) => request && port.answer(request, [], error)
    const server = activeKey()
    if (!server) return void answer(SIGNED_OUT)
    carPlay(server, id).then(
      async (plays) => {
        if (plays && request) await started()
        answer(plays ? undefined : 'There’s nothing to play here.')
      },
      (e: Error) => {
        console.error('car: cannot play', id, e)
        answer(e.message)
      },
    )
  })
  let sent: boolean | null | undefined
  const tell = () => {
    const state = queue.get()
    const shuffled = !state || state.radio || state.items.length < 2 ? null : !!state.original
    if (shuffled !== sent) port.player({ shuffled: (sent = shuffled) })
  }
  queue.subscribe(tell)
  tell()
}

type CarPlugin = {
  addListener(event: 'children', listener: (ask: { request: string; parent: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'play', listener: (ask: { id: string; request?: string }) => void): Promise<PluginListenerHandle>
  answer(options: { request: string; items: CarNode[]; error?: string; origin?: string; token?: string }): Promise<void>
  player(state: { shuffled: boolean | null }): Promise<void>
}

/** Connects the phone apps' car plugin (a shell may hand its own port, as the e2e's fake one does). */
export function installCar() {
  const here = shell()
  if (!here || here.tv || (here.platform !== 'android' && here.platform !== 'ios')) return
  if (here.car) return connectCar(here.car)
  const plugin = registerPlugin<CarPlugin>('Car')
  connectCar({
    onChildren: (listener) => void plugin.addListener('children', listener),
    onPlay: (listener) => void plugin.addListener('play', listener),
    // Only CarPlay loads covers itself: Android's side has no use for the token.
    answer: (request, items, error, server) => void plugin.answer({ request, items, ...(error ? { error } : {}), ...(here.platform === 'ios' ? server : {}) }).catch(() => {}),
    player: (state) => void plugin.player(state).catch(() => {}),
  })
}
