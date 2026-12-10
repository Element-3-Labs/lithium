import { useEffect, useRef } from 'react'

/**
 * The server's event connection (web lib/events.ts), one while signed in: casting (`lib/cast.ts`)
 * and remote control (`lib/remote.ts`) both use it. What this TV announces and reports is sent again
 * after each reconnect.
 */

export type ServerEvent = { type: string; data: unknown }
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
        let event: ServerEvent
        try {
          event = JSON.parse(String(message.data))
        } catch {
          return
        }
        listeners.forEach((listener) => listener(event))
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
