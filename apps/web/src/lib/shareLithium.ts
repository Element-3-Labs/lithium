import { createStore } from './store'

/** The open Share Lithium dialog (one, in the default layout) and what gets focus back when it closes. */
export const shareOpen = createStore<{ opener: Element | null } | null>(null)
export const openShare = (opener: Element | null = document.activeElement) => shareOpen.set({ opener })
