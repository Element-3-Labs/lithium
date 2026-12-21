import { registerPlugin } from '@capacitor/core'
import { parseShareLink, pathServer } from '@lithium/core'
import { toast } from 'sonner'
import { shell } from './connection'
import { inUse, servers } from './servers'

/** Where a shared link (`https://lithium.stream/open#…`, `lithium://open?to=…`) takes the app, or null when it isn't one. */
export function linkTarget(href: string, known = servers.get()): string | null {
  const link = parseShareLink(href)
  if (!link) return null
  const key = pathServer(link.path)
  // Signed in to its server here: the page. Otherwise that server's sign-in, then the page.
  if (key && known.some((s) => s.key === key && inUse(s))) return link.path
  return `/connect?address=${encodeURIComponent(link.address)}&next=${encodeURIComponent(link.path)}`
}

/** Opens shared links handed to the app: the iOS and Android apps (lithium.stream/open on iOS, lithium://open on Android), the desktop app (lithium://open). */
export function installOpenLinks(navigate: (to: string) => unknown) {
  const open = (href: string | null | undefined) => {
    if (!href) return
    const to = linkTarget(href)
    if (to) navigate(to)
    else toast.error('That link doesn’t open a Lithium page')
  }
  const platform = shell()?.platform
  if (platform === 'ios' || platform === 'android') {
    const app = registerPlugin<{ addListener(event: 'appUrlOpen', listener: (e: { url: string }) => void): Promise<unknown>; getLaunchUrl(): Promise<{ url?: string } | undefined> }>('App')
    void app.addListener('appUrlOpen', (e) => open(e.url))
    void app.getLaunchUrl().then((launch) => open(launch?.url), () => {})
  } else if (platform === 'desktop') {
    void import('@tauri-apps/api/event').then(({ listen }) => listen<string>('open-link', (e) => open(e.payload)))
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke<string | null>('launch_link').then(open, () => {}))
  }
}
