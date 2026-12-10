import { shell } from './connection'
import { createStore } from './store'
import { isTv, tvBrowser } from './tv'

// The checkout is core's, shared with the Apple TV app.
export { SPONSORS, SPONSOR_PRESETS as PRESETS, type SponsorFrequency as Frequency, sponsorUrl } from '@lithium/core'

/** The open sponsor dialog (one, in the default layout) and what gets focus back when it closes. */
export const sponsorOpen = createStore<{ opener: Element | null } | null>(null)
export const openSponsor = (opener: Element | null = document.activeElement) => sponsorOpen.set({ opener })

/** Not on TVs: paying there means a phone or a computer anyway. */
export const canSponsor = () => !isTv() && !shell()?.tv && !tvBrowser(navigator.userAgent)
