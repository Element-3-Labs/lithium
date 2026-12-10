import { DEFAULT_SIDEBAR, type SidebarPrefs, unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { api, useServers } from '@/lib/servers'
import { createStore } from '@/lib/store'
import { synced } from '@/lib/userSync'

export { arrange, DEFAULT_SIDEBAR, libraryEntry, moved, type SidebarPrefs } from '@lithium/core'

/** "Customize the sidebar", open in its dialog, with what opened it (the focus goes back there). */
export const sidebarDialog = createStore<{ opener: Element | null } | null>(null)
export const openSidebarSettings = (opener: Element | null = document.activeElement) => sidebarDialog.set({ opener })

/** By server key: the person's sidebar there (the default until loaded). */
const saved = createStore<Record<string, SidebarPrefs>>({})
const loading = new Set<string>()
let saving: ReturnType<typeof setTimeout> | undefined

/** The server the sidebar is read from and saved to: the person's first signed-in one (sync copies it to the others). */
function useHome(): string | null {
  return useServers()[0]?.key ?? null
}

/** The person's sidebar and how to change it (saved a moment later, so dragging doesn't flood). */
export function useSidebar(): [SidebarPrefs, (next: SidebarPrefs) => void] {
  const home = useHome()
  const all = saved.use()
  // Loaded again after a sync round brought something (another device or server changed it).
  const round = synced.use()
  useEffect(() => {
    const load = home && `${home} ${round}`
    if (!home || !load || loading.has(load)) return
    loading.add(load)
    void unwrap(api(home).GET('/api/v1/me/sidebar')).then(
      (prefs) => saved.set((s) => ({ ...s, [home]: { ...DEFAULT_SIDEBAR, ...prefs } })),
      () => loading.delete(load),
    )
  }, [home, round])
  const set = (next: SidebarPrefs) => {
    if (!home) return
    saved.set((s) => ({ ...s, [home]: next }))
    clearTimeout(saving)
    saving = setTimeout(() => void unwrap(api(home).PUT('/api/v1/me/sidebar', { body: next })).catch(() => {}), 400)
  }
  return [(home && all[home]) || DEFAULT_SIDEBAR, set]
}
