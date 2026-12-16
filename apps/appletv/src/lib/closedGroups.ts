import { storage } from './storage'
import { createStore } from './store'

/** The groups of the settings list this TV closed, by name (web lib/closedGroups.ts); the others are open. */
export const closedGroups = createStore<string[]>([])

export async function loadClosedGroups() {
  const saved: unknown = JSON.parse((await storage.get('closedSettingsGroups').catch(() => null)) ?? '[]')
  if (Array.isArray(saved)) closedGroups.set(saved)
}

export function toggleGroup(label: string) {
  closedGroups.set((closed) => (closed.includes(label) ? closed.filter((c) => c !== label) : [...closed, label]))
  void storage.set('closedSettingsGroups', JSON.stringify(closedGroups.get())).catch(() => {})
}
