import type { ApiClient } from '@lithium/api-client'
import { DEFAULT_SIDEBAR, type SidebarPrefs, unwrap } from '@lithium/core'
import { createStore } from './store'

/** The person's sidebar (GET/PUT /me/sidebar, shared with their other apps): the sidebar and Appearance → Sidebar follow it. */
export const sidebarPrefs = createStore<SidebarPrefs>(DEFAULT_SIDEBAR)

/** "Customize the sidebar", open in its dialog (web lib/sidebar.ts `sidebarDialog`). */
export const sidebarDialog = createStore(false)
export const openSidebarSettings = () => sidebarDialog.set(true)

export function loadSidebar(api: ApiClient) {
  void unwrap(api.GET('/api/v1/me/sidebar')).then((p) => sidebarPrefs.set({ ...DEFAULT_SIDEBAR, ...p }), () => {})
}

/** Shows the change at once and keeps it with the account. */
export function saveSidebar(api: ApiClient, next: SidebarPrefs) {
  sidebarPrefs.set(next)
  void api.PUT('/api/v1/me/sidebar', { body: next }).catch(() => {})
}
