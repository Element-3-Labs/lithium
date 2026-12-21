import { useEffect, useRef } from 'react'
import { socketClosed, socketOpened, setMessage } from './reachability'
import { api, entry, inUse, servers } from './servers'

/** A server event; `server` is the key of the server that sent it. */
export type ServerEvent = { type: string; data: Record<string, unknown>; server: string }
type Listener = (event: ServerEvent) => void

const listeners = new Set<Listener>()
/** One socket per signed-in server, while any component listens. */
const sockets = new Map<string, WebSocket>()
const retries = new Map<string, number>()

function eventsUrl(key: string): string {
  const base = entry(key)?.url
  if (base) return `${base.replace(/^http/, 'ws')}/api/v1/events`
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/events`
}

function connect(key: string) {
  // Apps can't set headers on a WebSocket: the token travels as a subprotocol (see events.rs).
  const token = entry(key)?.token
  const socket = new WebSocket(eventsUrl(key), token ? ['lithium', `bearer.${token}`] : undefined)
  sockets.set(key, socket)
  socket.onopen = () => {
    if (announcement) socket.send(announcement)
    if (appReport) socket.send(appReport)
  }
  socket.onmessage = (message) => {
    try {
      const event = { ...(JSON.parse(message.data) as Omit<ServerEvent, 'server'>), server: key }
      // The server's own first word: only then is it up (a proxy in front of a stopped server may accept the socket).
      if (event.type === 'hello') {
        socketOpened(key)
        retries.set(key, 0)
        // The owner's message for when the server is down, fresh after each sign-in and reconnect.
        void api(key)
          .GET('/api/v1/me')
          .then(({ data }) => data && setMessage(key, data.unavailable_message), () => {})
      }
      if (event.type === 'server.changed' && 'unavailable_message' in event.data) setMessage(key, event.data.unavailable_message as string | null)
      listeners.forEach((listener) => listener(event))
    } catch {
      // Ignore malformed messages; servers only send JSON.
    }
  }
  socket.onclose = () => {
    // Closed on purpose by `sync`, which has already let it go (and maybe opened a new one): nothing to do.
    if (sockets.get(key) !== socket) return
    sockets.delete(key)
    if (listeners.size === 0 || !entry(key)?.user) return
    // Still closed after the grace time: ask the server; the API client records whether it answered.
    socketClosed(key, () => void api(key).GET('/api/v1/health').catch(() => {}))
    const retry = Math.min((retries.get(key) ?? 0) + 1, 6)
    retries.set(key, retry)
    setTimeout(() => sync(), 500 * 2 ** retry)
  }
}

/** Opens sockets for signed-in servers and closes the others (or all, when nobody listens). */
function sync() {
  const wanted = new Set(listeners.size ? servers.get().filter(inUse).map((s) => s.key) : [])
  for (const [key, socket] of sockets) {
    // A server now reached at another address (its home one, or back) gets a socket there.
    if (wanted.has(key) && socket.url === eventsUrl(key)) continue
    // Let it go now, so a listener that comes back before it has closed gets a new socket.
    sockets.delete(key)
    socket.close()
  }
  for (const key of wanted) if (!sockets.has(key)) connect(key)
}

/** This device's casting announcement, sent on every socket (see `announce`). */
let announcement: string | null = null

/** Offers this device for casting on every server's socket (`null` withdraws it); reconnects repeat it. */
export function announce(data: { name: string; kind: 'tv' | 'desktop' | 'phone' | 'browser' } | null) {
  const message = JSON.stringify({ type: 'receiver', data })
  if (!data && !announcement) return
  announcement = data ? message : null
  for (const socket of sockets.values()) if (socket.readyState === WebSocket.OPEN) socket.send(message)
}

/** What this app shows, for agents (see `reportApp`), sent on every socket. */
let appReport: string | null = null

/** Tells every server what this app shows, for agents (`null`: agent control off); reconnects repeat it. */
export function reportApp(data: object | null) {
  const message = JSON.stringify({ type: 'app', data })
  if (!data && !appReport) return
  appReport = data ? message : null
  for (const socket of sockets.values()) if (socket.readyState === WebSocket.OPEN) socket.send(message)
}

/** Sends a message on server `key`'s socket, when open. */
export function sendEvent(key: string, message: object) {
  const socket = sockets.get(key)
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

let watching = false

/** Calls `listener` for every event of every signed-in server while the calling component is mounted. */
export function useEvents(listener: Listener) {
  const latest = useRef(listener)
  latest.current = listener
  useEffect(() => {
    if (!watching) {
      watching = true
      // Signing in to or removing a server opens or closes its socket.
      servers.subscribe(sync)
    }
    const forward: Listener = (event) => latest.current(event)
    listeners.add(forward)
    sync()
    return () => {
      listeners.delete(forward)
      sync()
    }
  }, [])
}
