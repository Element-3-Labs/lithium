import { useEffect, useRef } from 'react'

/**
 * The servers' event connections (web lib/events.ts), one per server in use: casting (`lib/cast.ts`)
 * and remote control (`lib/remote.ts`) listen to every one; a page to its own server's. What this TV
 * announces and reports goes on every connection, and again after each reconnect.
 */

/** A server event; `server` is the key of the server that sent it. */
export type ServerEvent = { type: string; data: Record<string, unknown>; server: string }
type Listener = (event: ServerEvent) => void

const listeners = new Set<Listener>()
/** The open connections, by server key. */
const sockets = new Map<string, WebSocket>()
/** The casting announcement and the app report, as last sent (null: none). */
let announcement: string | null = null
let report: string | null = null

/** The server's events URL (`ws(s)://…/api/v1/events`). */
export const eventsUrl = (server: string) => `${server.replace(/^http/, 'ws')}/api/v1/events`

/** Reconnect delay after `attempt` failures: 1 s doubling, at most 30 s. */
export const retryDelay = (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000)

function sendAll(message: string) {
  for (const socket of sockets.values()) if (socket.readyState === WebSocket.OPEN) socket.send(message)
}

/** Sends a message on server `server`'s connection, when open. */
export function sendEvent(server: string, message: object) {
  const socket = sockets.get(server)
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

/** Offers this TV for casting on every server (`null` withdraws it). */
export function announce(data: { name: string; kind: 'tv' } | null) {
  if (!data && !announcement) return
  const message = JSON.stringify({ type: 'receiver', data })
  announcement = data ? message : null
  sendAll(message)
}

/** Tells every server what this app shows and plays, for the person's other apps and agents. */
export function reportApp(data: object) {
  report = JSON.stringify({ type: 'app', data })
  sendAll(report)
}

/** Parses a socket message from server `server`; null when it isn't a JSON event. */
export function parseEvent(raw: unknown, server: string): ServerEvent | null {
  try {
    const event = JSON.parse(String(raw)) as ServerEvent
    return event && typeof event.type === 'string' ? { type: event.type, data: event.data ?? {}, server } : null
  } catch {
    return null
  }
}

/** Calls `listener` for the events of server `server` (`null`: of every server) while the calling component is mounted. */
export function useServerEvents(listener: Listener, server: string | null) {
  const latest = useRef({ listener, server })
  latest.current = { listener, server }
  useEffect(() => {
    const forward: Listener = (event) => {
      const { listener: current, server: from } = latest.current
      if (from === null || event.server === from) current(event)
    }
    listeners.add(forward)
    return () => void listeners.delete(forward)
  }, [])
}

/** Holds one connection to server `key` while it's in use, reconnecting after a drop. */
function connect(key: string, url: string, token: string): () => void {
  let attempt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  const open = () => {
    // The token travels as a subprotocol, as in the web app (see the server's events.rs).
    const current = new WebSocket(eventsUrl(url), ['lithium', `bearer.${token}`])
    sockets.set(key, current)
    current.onopen = () => {
      if (announcement) current.send(announcement)
      if (report) current.send(report)
    }
    current.onmessage = (message) => {
      const event = parseEvent(message.data, key)
      // The server's own first word (web lib/events.ts): a proxy in front of a stopped server may accept the socket, so retries back off until then.
      if (event?.type === 'hello') attempt = 0
      if (event) listeners.forEach((listener) => listener(event))
    }
    current.onclose = () => {
      if (sockets.get(key) === current) sockets.delete(key)
      if (closed) return
      timer = setTimeout(open, retryDelay(attempt++))
    }
  }
  open()
  return () => {
    closed = true
    clearTimeout(timer)
    sockets.get(key)?.close()
    sockets.delete(key)
  }
}

/** Holds a connection to each server in use (`key url token` lines), opening and closing them as the list changes. */
export function useEventConnections(servers: { key: string; url: string; token: string | null }[]) {
  const wanted = servers.flatMap((s) => (s.token ? [`${s.key} ${s.url} ${s.token}`] : [])).join('\n')
  useEffect(() => {
    const closers = wanted ? wanted.split('\n').map((line) => connect(...(line.split(' ') as [string, string, string]))) : []
    return () => {
      closers.forEach((close) => close())
      // With no server left (signed out of all), the next sign-in announces and reports afresh.
      if (!sockets.size) {
        announcement = null
        report = null
      }
    }
  }, [wanted])
}

/** Events that change the person's requests (web pages/requests.tsx). */
export const requestsChanged = (event: ServerEvent) => event.type === 'request.changed' || event.type === 'wanted.changed' || event.type.startsWith('download.') || event.type === 'library.scan'

/** New posters and info in library `id`, or its scan finished (web pages/libraries/[server]/[id].tsx). */
export const libraryChanged = (event: ServerEvent, id: number) =>
  (event.type === 'metadata.updated' || (event.type === 'library.scan' && event.data.state === 'finished')) && event.data.library_id === id

/**
 * Calls `reload` once a burst of matching events of server `server` settles (`wait` ms after the last), while the screen is
 * mounted: the web's debounced reloads on Requests and a library page.
 */
export function useReloadOn(matches: (event: ServerEvent) => boolean, reload: () => void, wait: number, server: string | null) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useServerEvents((event) => {
    if (!matches(event)) return
    clearTimeout(timer.current)
    timer.current = setTimeout(reload, wait)
  }, server)
}
