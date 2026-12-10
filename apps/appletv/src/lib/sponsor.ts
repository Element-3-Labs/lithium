import { createStore } from './store'

/** The open Sponsor Lithium dialog (web lib/sponsor.ts `sponsorOpen`), mounted once in the shell. */
export const sponsorOpen = createStore(false)

/** The open Share Lithium dialog (web lib/shareLithium.ts `shareOpen`), mounted once in the shell. */
export const shareOpen = createStore(false)
