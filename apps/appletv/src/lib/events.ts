import { useEffect, useRef } from 'react'

/**
 * The server's event connection (web lib/events.ts), one while signed in: casting (`lib/cast.ts`)
 * and remote control (`lib/remote.ts`) both use it. What this TV announces and reports is sent again
 * after each reconnect.
 */

export type ServerEvent = { type: string; data: Record<string, unknown> }
type Listener = (event: ServerEvent) => void

const listeners = new Set<Listener>()
let socket: WebSocket | null = null
/** The casting announcement and the app report, as last sent (null: none). */
let announcement: string | null = null
let report: string | null = null

/** The server's events URL (`ws(s)://…/api/v1/events`). */
export const eventsUrl = (server: string) => `${server.replace(/^http/, 'ws')}/api/v1/events`

/** Reconnect delay after `attempt` failures: 1 s doubling, at most 30 s. */
export const retryDelay = (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000)

function send(message: string) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(message)
}

/** Sends a message on the connection, when open. */
export const sendEvent = (message: object) => send(JSON.stringify(message))

/** Offers this TV for casting (`null` withdraws it). */
export function announce(data: { name: string; kind: 'tv' } | null) {
  if (!data && !announcement) return
  const message = JSON.stringify({ type: 'receiver', data })
  announcement = data ? message : null
  send(message)
}

/** Tells the server what this app shows and plays, for the person's other apps and agents. */
export function reportApp(data: object) {
  report = JSON.stringify({ type: 'app', data })
  send(report)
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

/** Calls `listener` for every server event while the calling component is mounted. */
export function useServerEvents(listener: Listener) {
  const latest = useRef(listener)
  latest.current = listener
  useEffect(() => {
    const forward: Listener = (event) => latest.current(event)
    listeners.add(forward)
    return () => void listeners.delete(forward)
  }, [])
}

/** Holds the connection while signed in, reconnecting after a drop. */
export function useEventConnection(server: string | null, token: string | null) {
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
        if (report) current.send(report)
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
      // Another account's session announces and reports afresh.
      announcement = null
      report = null
    }
  }, [server, token])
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
  useServerEvents((event) => {
    if (!matches(event)) return
    clearTimeout(timer.current)
    timer.current = setTimeout(reload, wait)
  })
}
