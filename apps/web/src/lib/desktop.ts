/** Inside the Tauri desktop app (not a plain browser). */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** Starts the server bundled with the desktop app (or finds it running): its local address. */
export async function startServer(): Promise<string> {
  const { invoke } = await import('@tauri-apps/api/core')
  try {
    return await invoke<string>('start_server')
  } catch (e) {
    throw new Error(typeof e === 'string' ? e.charAt(0).toUpperCase() + e.slice(1) + '.' : String(e))
  }
}

/** The web address a clicked link leads to, when it leaves the app (another site, over http/https): what the desktop app opens in the browser. */
export function externalLink(href: string, origin: string): string | null {
  try {
    const url = new URL(href, origin)
    return /^https?:$/.test(url.protocol) && url.origin !== origin ? url.href : null
  } catch {
    return null
  }
}
