import { storage } from './storage'
import { createStore } from './store'

/** The groups of the settings list this TV opened or closed, by name (web lib/settingsGroups.ts); the others are closed, but for the page shown's. */
export const groupChoices = createStore<Record<string, boolean>>({})

export async function loadGroupChoices() {
  const saved: unknown = JSON.parse((await storage.get('settingsGroups').catch(() => null)) ?? '{}')
  if (saved && typeof saved === 'object') groupChoices.set(saved as Record<string, boolean>)
}

export function setGroup(label: string, open: boolean) {
  groupChoices.set((all) => ({ ...all, [label]: open }))
  void storage.set('settingsGroups', JSON.stringify(groupChoices.get())).catch(() => {})
}
