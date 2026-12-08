import { type Sleep } from '@lithium/core'
import { createStore } from './store'

// The timer's rules live in @lithium/core (shared with the Apple TV app).
export { type Sleep, SLEEP_FADE_MS, sleepGain, sleepIn, sleepLabel, sleepsAfter } from '@lithium/core'

/** Per device and not kept: a restart forgets it. */
export const sleepTimer = createStore<Sleep | null>(null)
