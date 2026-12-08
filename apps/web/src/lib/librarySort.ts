import type { LibraryView } from '@lithium/core'

export { DEFAULT_VIEW, type LibraryView, naturalOrder, type Order, parseView, type Sort, SORTS, viewParams, viewQuery } from '@lithium/core'

const key = (library: string) => `lithium-library-view:${library}`

/** The view last used for a library on this device. */
export function savedView(library: string): Partial<LibraryView> | null {
  try {
    return JSON.parse(localStorage.getItem(key(library)) ?? 'null') as Partial<LibraryView> | null
  } catch {
    return null
  }
}

export function saveView(library: string, view: LibraryView) {
  try {
    localStorage.setItem(key(library), JSON.stringify(view))
  } catch {
    // Storage off: the address still keeps the view.
  }
}
