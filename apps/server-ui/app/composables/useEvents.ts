type ServerEvent = { type: string; data: Record<string, unknown> }
type Listener = (event: ServerEvent) => void

const listeners = new Set<Listener>()
let socket: WebSocket | undefined
let retry = 0

function connect() {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/v1/events`
  socket = new WebSocket(url)
  socket.onopen = () => (retry = 0)
  socket.onmessage = (message) => {
    try {
      const event = JSON.parse(message.data) as ServerEvent
      listeners.forEach((listener) => listener(event))
    } catch {
      // Ignore malformed messages; the server only sends JSON.
    }
  }
  socket.onclose = () => {
    socket = undefined
    if (listeners.size === 0) return
    retry = Math.min(retry + 1, 6)
    setTimeout(() => listeners.size && !socket && connect(), 500 * 2 ** retry)
  }
}

/** Calls `listener` for every server event while the calling component is mounted. */
export function useEvents(listener: Listener) {
  onMounted(() => {
    listeners.add(listener)
    if (!socket) connect()
  })
  onBeforeUnmount(() => {
    listeners.delete(listener)
    if (listeners.size === 0) socket?.close()
  })
}
