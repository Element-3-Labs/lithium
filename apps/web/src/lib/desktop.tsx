import { formatBytes } from '@lithium/core'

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

/** The line under the update's progress bar: "42% · 31 MB of 74 MB", or what arrived when the size is unknown. */
export function updateProgress(downloaded: number, total: number | null): { percent: number | null; line: string } {
  if (!total) return { percent: null, line: formatBytes(downloaded) }
  const percent = Math.min(100, Math.floor((downloaded / total) * 100))
  return { percent, line: `${percent}% · ${formatBytes(downloaded)} of ${formatBytes(total)}` }
}

/**
 * The desktop app found a newer Lithium: a lasting note offers to install it. Installing shows a
 * progress bar in the same note, then restarts the app. Nothing installs unless the person chooses to.
 */
export async function installDesktopUpdates(): Promise<(() => void) | undefined> {
  if (!isDesktop) return
  const [{ listen }, { invoke }, { toast }, { Progress }] = await Promise.all([
    import('@tauri-apps/api/event'),
    import('@tauri-apps/api/core'),
    import('sonner'),
    import('@/components/ui/progress'),
  ])
  const id = 'lithium-update'

  async function install(version: string) {
    const bar = (percent: number | null, line: string) => (
      <span className="mt-2 flex flex-col gap-1.5">
        <Progress value={percent ?? 0} aria-label={`Downloading Lithium ${version}`} />
        <span className="tabular-nums">{line}</span>
      </span>
    )
    toast(`Downloading Lithium ${version}…`, { id, duration: Infinity, description: bar(0, 'Starting…'), action: undefined })
    const stops = await Promise.all([
      listen<{ downloaded: number; total: number | null }>('update-progress', ({ payload }) => {
        const { percent, line } = updateProgress(payload.downloaded, payload.total)
        toast(`Downloading Lithium ${version}…`, { id, duration: Infinity, description: bar(percent, line) })
      }),
      listen('update-installing', () => toast.loading(`Installing Lithium ${version}…`, { id, duration: Infinity, description: 'Lithium restarts when it’s done.' })),
    ])
    try {
      await invoke('install_update')
    } catch (e) {
      toast.error(`The update couldn’t be installed: ${typeof e === 'string' ? e : String(e)}`, {
        id,
        duration: Infinity,
        description: undefined,
        action: { label: 'Try again', onClick: () => void install(version) },
      })
    } finally {
      for (const stop of stops) stop()
    }
  }

  return listen<{ version: string }>('update-available', ({ payload }) => {
    toast(`Lithium ${payload.version} is available`, {
      id,
      duration: Infinity,
      action: { label: 'Install and restart', onClick: () => void install(payload.version) },
    })
  })
}

/** Brings the main window forward: restored, shown and focused. On macOS that switches to its Space, on Windows to its desktop. */
export async function bringToFront() {
  if (!isDesktop) return
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('tray_open_main')
}
