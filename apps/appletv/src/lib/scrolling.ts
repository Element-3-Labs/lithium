import { makeMutable } from 'react-native-reanimated'

/**
 * When a list last started a scroll (ms since 1970): a featured title's colours and backdrop wait until
 * it's over (artwork.tsx), so a recolour never lands in a scroll.
 */
export const lastScroll = makeMutable(0)

/** A list moved (a FlatList's `onScroll`: it sets its own event rate for its windowing). */
export const noteScroll = () => void (lastScroll.value = Date.now())

/** For a ScrollView: notes its scrolling, a few times a second. */
export const notesScroll = { onScroll: noteScroll, scrollEventThrottle: 100 } as const

/**
 * How long a scroll to the focused item takes: Core Animation plays it (patches/react-native-tvos.patch),
 * so the list reports its new place once, at the start, and nothing until it's there.
 */
export const SCROLL_MS = 500

/** After a scroll, the colours change this long after it's over. */
const SETTLE = 50

/** How long until the last scroll is over (0: now). */
export const stillIn = (now = Date.now(), last = lastScroll.value) => Math.max(0, last + SCROLL_MS + SETTLE - now)
