/** Inside the Tauri desktop app (not a plain browser). */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/**
 * Starts the server bundled with the desktop app (or finds it running): its local address.
 * `shared`: on the home network for other devices, or for this computer only (remembered; a
 * change restarts it). Left out, the last choice stays.
 */
export async function startServer(shared?: boolean): Promise<string> {
  const { invoke } = await import('@tauri-apps/api/core')
  try {
    return await invoke<string>('start_server', { shared: shared ?? null })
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

/** This computer's own server, as the device lists it. */
export const isOwnServer = (url: string) => /^http:\/\/127\.0\.0\.1:\d+$/.test(url)

const LOCAL = 'lithium-local-only'
/** Whether this computer's server is for this computer only ("My files on this computer"). */
export function localOnly(): boolean {
  try {
    return localStorage.getItem(LOCAL) === '1'
  } catch {
    return false
  }
}
/** Keeps this computer's server to itself, or opens it to the home network. */
export async function shareServer(shared: boolean): Promise<string> {
  const url = await startServer(shared)
  try {
    if (shared) localStorage.removeItem(LOCAL)
    else localStorage.setItem(LOCAL, '1')
  } catch {
    // Storage off: the choice is still kept by the app.
  }
  return url
}
