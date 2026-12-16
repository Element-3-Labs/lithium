import { createStore } from './store'

/** The open Share Lithium dialog (web lib/shareLithium.ts `shareOpen`), mounted once in the shell. */
export const shareOpen = createStore(false)
