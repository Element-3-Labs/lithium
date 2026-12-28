import { formatBytes } from '@lithium/core'
import { Loader2 } from 'lucide-react'
import { createStore } from './store'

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

/** "Check for updates" in the desktop app: what the last check found. */
export type DesktopUpdate =
  | { state: 'idle' | 'checking' | 'current' }
  | { state: 'available' | 'installing'; version: string }
  | { state: 'failed'; message: string }
export const desktopUpdate = createStore<DesktopUpdate>({ state: 'idle' })

const HOURLY = 60 * 60 * 1000
const UPDATE_TOAST = 'lithium-update'
/** The version already offered by an automatic check: the hourly check doesn't offer it again. */
let offered: string | null = null

/**
 * Looks for a newer Lithium and offers it in a lasting note. On demand (`manual`), it also says
 * when Lithium is up to date or the check failed, and offers a version it already offered.
 */
export async function checkDesktopUpdate(manual = false) {
  const { state } = desktopUpdate.get()
  if (!isDesktop || state === 'checking' || state === 'installing') return
  const [{ invoke }, { toast }] = await Promise.all([import('@tauri-apps/api/core'), import('sonner')])
  desktopUpdate.set({ state: 'checking' })
  try {
    const found = await invoke<{ version: string } | null>('check_update')
    // An install started meanwhile keeps its spinner: this check's answer no longer matters.
    if (desktopUpdate.get().state === 'installing') return
    desktopUpdate.set(found ? { state: 'available', version: found.version } : { state: 'current' })
    if (found && (manual || offered !== found.version)) {
      offered = found.version
      toast(`Lithium ${found.version} is available`, {
        id: UPDATE_TOAST,
        duration: Infinity,
        action: installAction('Install and restart', found.version),
      })
    } else if (!found && manual) toast.success('Lithium is up to date')
  } catch (e) {
    if (desktopUpdate.get().state === 'installing') return
    const message = typeof e === 'string' ? e : String(e)
    desktopUpdate.set({ state: 'failed', message })
    if (manual) toast.error(`Couldn’t check for updates: ${message}`)
  }
}

/** The note's button. The note stays once it's pressed (Sonner closes one otherwise), to show what goes on. */
const installAction = (label: string, version: string) => ({
  label,
  onClick: (event: React.MouseEvent) => {
    event.preventDefault()
    void installDesktopUpdate(version)
  },
})

/** Installs the update with a progress bar in its note, then restarts the app. */
export async function installDesktopUpdate(version: string) {
  if (desktopUpdate.get().state === 'installing') return
  // Stays "installing" until the app restarts: the About page's button shows a spinner meanwhile.
  desktopUpdate.set({ state: 'installing', version })
  const { toast } = await import('sonner')
  const id = UPDATE_TOAST
  // At once, before anything loads or downloads: the button spins until the progress takes its place.
  toast(`Lithium ${version} is available`, {
    id,
    duration: Infinity,
    description: 'Starting the download…',
    action: (
      <button type="button" data-button disabled aria-busy className="gap-1.5 opacity-70">
        <Loader2 className="size-3.5 motion-safe:animate-spin" /> Install and restart
      </button>
    ),
  })
  const [{ listen }, { invoke }, { Progress }] = await Promise.all([
    import('@tauri-apps/api/event'),
    import('@tauri-apps/api/core'),
    import('@/components/ui/progress'),
  ])
  const bar = (percent: number | null, line: string) => (
    <span className="mt-2 flex flex-col gap-1.5">
      <Progress value={percent ?? 0} aria-label={`Downloading Lithium ${version}`} />
      <span className="tabular-nums">{line}</span>
    </span>
  )
  const stops = await Promise.all([
    listen<{ downloaded: number; total: number | null }>('update-progress', ({ payload }) => {
      const { percent, line } = updateProgress(payload.downloaded, payload.total)
      toast(`Downloading Lithium ${version}…`, { id, duration: Infinity, description: bar(percent, line), action: undefined })
    }),
    listen('update-installing', () => toast.loading(`Installing Lithium ${version}…`, { id, duration: Infinity, description: 'Lithium restarts when it’s done.', action: undefined })),
  ])
  try {
    await invoke('install_update')
  } catch (e) {
    desktopUpdate.set({ state: 'available', version })
    toast.error(`The update couldn’t be installed: ${typeof e === 'string' ? e : String(e)}`, {
      id,
      duration: Infinity,
      description: undefined,
      action: installAction('Try again', version),
    })
  } finally {
    for (const stop of stops) stop()
  }
}

/**
 * The desktop app's updates: checked when the app opens, every hour, and from the tray's
 * "Check for Updates…". Nothing installs unless the person chooses to.
 */
export async function installDesktopUpdates(): Promise<(() => void) | undefined> {
  if (!isDesktop) return
  const { listen } = await import('@tauri-apps/api/event')
  void checkDesktopUpdate()
  const timer = setInterval(() => void checkDesktopUpdate(), HOURLY)
  const unlisten = await listen('check-updates', () => void checkDesktopUpdate(true))
  return () => {
    clearInterval(timer)
    unlisten()
  }
}

/** Brings the main window forward: restored, shown and focused. On macOS that switches to its Space, on Windows to its desktop. */
export async function bringToFront() {
  if (!isDesktop) return
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('tray_open_main')
}
