import { shell } from './connection'
import { createStore } from './store'
import { isTv, tvBrowser } from './tv'

// The checkout is core's, shared with the Apple TV app.
export { SPONSORS, SPONSOR_PRESETS as PRESETS, type SponsorFrequency as Frequency, sponsorUrl } from '@lithium/core'

/** The open sponsor dialog (one, in the default layout) and what gets focus back when it closes. */
export const sponsorOpen = createStore<{ opener: Element | null } | null>(null)
export const openSponsor = (opener: Element | null = document.activeElement) => sponsorOpen.set({ opener })

/** Share Lithium shows everywhere but on TVs, which have nothing to share with. */
export const canShare = () => !isTv() && !shell()?.tv && !tvBrowser(navigator.userAgent)
/** Only on web pages and the desktop app: the App Store and Google Play allow no donation outside their own payments. */
export const canSponsor = () => canShare() && (!shell() || shell()?.platform === 'desktop')
