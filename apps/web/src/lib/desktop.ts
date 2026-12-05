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

/** The local server owner's generated password, from the system keychain; null when none is saved. */
export async function localSecret(): Promise<string | null> {
  if (!isDesktop) return null
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<string | null>('local_secret_get')
}

/** Saves the local server owner's password in the system keychain. */
export async function saveLocalSecret(password: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('local_secret_set', { password })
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

/**
 * The desktop app found a newer Lithium: a lasting note offers to install it, which restarts the
 * app. Nothing installs unless the person chooses to.
 */
export async function installDesktopUpdates(): Promise<(() => void) | undefined> {
  if (!isDesktop) return
  const [{ listen }, { invoke }, { toast }] = await Promise.all([import('@tauri-apps/api/event'), import('@tauri-apps/api/core'), import('sonner')])
  return listen<{ version: string }>('update-available', ({ payload }) => {
    toast(`Lithium ${payload.version} is available`, {
      id: 'lithium-update',
      duration: Infinity,
      action: {
        label: 'Install and restart',
        onClick: () =>
          void invoke('install_update').catch((e: unknown) => toast.error(`The update couldn’t be installed: ${typeof e === 'string' ? e : String(e)}`)),
      },
    })
  })
}
