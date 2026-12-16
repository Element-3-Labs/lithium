import { createStore } from './store'

const KEY = 'lithium-settings-groups'
function read(): Record<string, boolean> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return saved && typeof saved === 'object' ? (saved as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

/** The groups of the settings lists (`<list>/<group>`) this device opened or closed; the others are closed, but for the page shown's. */
export const groupChoices = createStore(read())
export function setGroup(id: string, open: boolean) {
  groupChoices.set((all) => ({ ...all, [id]: open }))
  try {
    localStorage.setItem(KEY, JSON.stringify(groupChoices.get()))
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}
