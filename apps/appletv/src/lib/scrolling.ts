import { makeMutable } from 'react-native-reanimated'

/**
 * When a list last moved (ms since 1970): a featured title's colours and backdrop wait until the
 * lists are still (artwork.tsx), so a recolour never lands in the end of a scroll.
 */
export const lastScroll = makeMutable(0)

/** A list moved (a FlatList's `onScroll`: it sets its own event rate for its windowing). */
export const noteScroll = () => void (lastScroll.value = Date.now())

/** For a ScrollView: notes its scrolling, a few times a second (enough for `STILL`). */
export const notesScroll = { onScroll: noteScroll, scrollEventThrottle: 100 } as const

/** How long the lists stay still before the colours change. */
export const STILL = 200

/** How long until the lists have been still for `STILL` (0: now). */
export const stillIn = (now = Date.now(), last = lastScroll.value) => Math.max(0, last + STILL - now)
