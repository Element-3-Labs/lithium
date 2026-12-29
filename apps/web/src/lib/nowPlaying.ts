import { createStore } from './store'

/** Whether the full-screen player shows. */
export const nowPlaying = createStore(false)

/** When it last opened (ms): a player drawn just after is the opening, later a song change. */
export let openedAt = 0

/** It added a history entry (a copy of the page's), so Back closes it rather than leaving the page. */
let pushed = false

export function openNowPlaying() {
  if (nowPlaying.get()) return
  history.pushState(history.state, '')
  pushed = true
  openedAt = Date.now()
  nowPlaying.set(true)
}

/** Closes it, taking its history entry back. */
export function closeNowPlaying() {
  if (!nowPlaying.get()) return
  // Closed at once (Back arrives later): a second close in the meantime would go back twice.
  const back = pushed
  pushed = false
  nowPlaying.set(false)
  if (back) history.back()
}

/** Closes it for a link that replaces its history entry (the album, the artist). */
export function leaveNowPlaying() {
  pushed = false
  nowPlaying.set(false)
}

if (typeof window !== 'undefined') {
  addEventListener('popstate', () => {
    if (!pushed) return
    pushed = false
    nowPlaying.set(false)
  })
  // The artwork's colours ease from song to song while it shows (styles.css).
  nowPlaying.subscribe(() => document.documentElement.toggleAttribute('data-now-playing', nowPlaying.get()))
}
