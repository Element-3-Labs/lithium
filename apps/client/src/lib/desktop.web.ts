/** Inside the Tauri desktop app (not a plain browser). */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  try {
    return await invoke<T>(command, args)
  } catch (e) {
    throw new Error(typeof e === 'string' ? e.charAt(0).toUpperCase() + e.slice(1) + '.' : String(e))
  }
}

/** Starts the server bundled with the app (or finds it running): its local address. */
export const startServer = () => call<string>('start_server')

/** Opens a server's web UI in a window of its own. */
export const openServerUi = (url: string) => call<void>('open_server_ui', { url })
