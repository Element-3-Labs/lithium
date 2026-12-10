import { useEffect, useRef } from 'react'

/** A server event (web lib/events.ts `ServerEvent`, for the one server this TV knows). */
export type ServerEvent = { type: string; data: Record<string, unknown> }
type Listener = (event: ServerEvent) => void

/** The server's events URL (`ws(s)://…/api/v1/events`). */
export const eventsUrl = (server: string) => `${server.replace(/^http/, 'ws')}/api/v1/events`

/** Reconnect delay after `attempt` failures: 1 s doubling, at most 30 s. */
export const retryDelay = (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000)

const listeners = new Set<Listener>()
let socket: WebSocket | null = null
/** What this TV announces on the socket (see `announce`), repeated on each reconnect. */
let announcement: string | null = null

/** Sends `message` on the open socket, if any. */
function send(message: string) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(message)
}

/** Offers this TV for casting (`null` withdraws it); reconnects repeat it (web `announce`). */
export function announce(data: { name: string; kind: 'tv' } | null) {
  const message = JSON.stringify({ type: 'receiver', data })
  if (!data && !announcement) return
  announcement = data ? message : null
  send(message)
}

/** Parses a socket message; null when it isn't a JSON event. */
export function parseEvent(raw: unknown): ServerEvent | null {
  try {
    const event = JSON.parse(String(raw)) as ServerEvent
    return event && typeof event.type === 'string' ? { type: event.type, data: event.data ?? {} } : null
  } catch {
    return null
  }
}

/**
 * Holds the server's event connection while signed in (one, in the root layout), reconnecting after a
 * drop, and hands every event to the screens listening (`useEvents`).
 */
export function useEventSocket(server: string | null, token: string | null) {
  useEffect(() => {
    if (!server || !token) return
    let attempt = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let closed = false
    const open = () => {
      // The token travels as a subprotocol, as in the web app (see the server's events.rs).
      const current = new WebSocket(eventsUrl(server), ['lithium', `bearer.${token}`])
      socket = current
      current.onopen = () => {
        attempt = 0
        if (announcement) current.send(announcement)
      }
      current.onmessage = (message) => {
        const event = parseEvent(message.data)
        if (event) listeners.forEach((listener) => listener(event))
      }
      current.onclose = () => {
        if (socket === current) socket = null
        if (closed) return
        timer = setTimeout(open, retryDelay(attempt++))
      }
    }
    open()
    return () => {
      closed = true
      clearTimeout(timer)
      socket?.close()
      socket = null
    }
  }, [server, token])
}

/** Calls `listener` for every server event while the calling screen is mounted (web `useEvents`). */
export function useEvents(listener: Listener) {
  const latest = useRef(listener)
  latest.current = listener
  useEffect(() => {
    const forward: Listener = (event) => latest.current(event)
    listeners.add(forward)
    return () => void listeners.delete(forward)
  }, [])
}

/** Events that change the person's requests (web pages/requests.tsx). */
export const requestsChanged = (event: ServerEvent) => event.type === 'request.changed' || event.type === 'wanted.changed' || event.type.startsWith('download.') || event.type === 'library.scan'

/** New posters and info in library `id`, or its scan finished (web pages/libraries/[server]/[id].tsx). */
export const libraryChanged = (event: ServerEvent, id: number) =>
  (event.type === 'metadata.updated' || (event.type === 'library.scan' && event.data.state === 'finished')) && event.data.library_id === id

/**
 * Calls `reload` once a burst of matching events settles (`wait` ms after the last), while the screen is
 * mounted: the web's debounced reloads on Requests and a library page.
 */
export function useReloadOn(matches: (event: ServerEvent) => boolean, reload: () => void, wait: number) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEvents((event) => {
    if (!matches(event)) return
    clearTimeout(timer.current)
    timer.current = setTimeout(reload, wait)
  })
}
