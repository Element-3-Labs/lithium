import { createStore } from './store'

const KEY = 'lithium-closed-settings-groups'
function read(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** The groups of the settings lists this device closed (`<list>/<group>`); the others are open. */
export const closedGroups = createStore(read())
export function toggleGroup(id: string) {
  closedGroups.set((closed) => (closed.includes(id) ? closed.filter((c) => c !== id) : [...closed, id]))
  try {
    localStorage.setItem(KEY, JSON.stringify(closedGroups.get()))
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}
