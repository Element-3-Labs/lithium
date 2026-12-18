/** How the Downloads page was last shown on a server: its chip, sort, filters and search. */
export type DownloadView = { filter: string; sort: string; indexer: string; library: string; query: string }

export const DEFAULT_VIEW: DownloadView = { filter: 'all', sort: 'added', indexer: 'all', library: 'all', query: '' }

/** The saved view, with defaults for what's missing, unreadable or no longer offered. */
export function parseDownloadView(saved: string | null, { filters, sorts }: { filters: string[]; sorts: string[] }): DownloadView {
  try {
    const value = JSON.parse(saved ?? '{}') as Record<string, unknown>
    if (!value || typeof value !== 'object') return DEFAULT_VIEW
    const text = (key: keyof DownloadView, allowed?: string[]) => {
      const v = value[key]
      return typeof v === 'string' && (!allowed || allowed.includes(v)) ? v : DEFAULT_VIEW[key]
    }
    return { filter: text('filter', filters), sort: text('sort', sorts), indexer: text('indexer'), library: text('library'), query: text('query') }
  } catch {
    return DEFAULT_VIEW
  }
}

const storageKey = (server: string) => `lithium-downloads-view:${server}`

export function loadDownloadView(server: string, offered: { filters: string[]; sorts: string[] }): DownloadView {
  try {
    return parseDownloadView(localStorage.getItem(storageKey(server)), offered)
  } catch {
    return DEFAULT_VIEW
  }
}

export function saveDownloadView(server: string, view: DownloadView) {
  try {
    localStorage.setItem(storageKey(server), JSON.stringify(view))
  } catch {
    // Private mode or storage off: the view is kept until the page closes.
  }
}
