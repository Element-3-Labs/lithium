/**
 * The computer waking from sleep. Nothing pauses a song or a video when a computer sleeps: it went on
 * the moment the lid opened. On waking, everything pauses (see `onePlaying`), and for a few seconds
 * nothing starts on its own (headphones reconnecting send "play"), until a click or a key.
 *
 * A sleep shows as the wall clock (`Date.now`) jumping while the page's monotonic clock
 * (`performance.now`, stopped during sleep on macOS and Linux) didn't. A tab's timers slowed down in
 * the background move both clocks alike.
 */

/** How much more the wall clock may move than the monotonic one: more is a sleep. */
const SLEPT_MS = 5_000
/** A gap this long between two ticks is a sleep too (no background tab's timer waits more than a minute). */
// shortcut: Windows's monotonic clock goes on during sleep, so only a sleep over this long is seen there; a native power event from the desktop app would catch every one.
const GAP_MS = 90_000
/** After waking, how long a start without a click or a key is refused. */
const QUIET_MS = 10_000
const TICK_MS = 2_000

/** Whether two ticks `wallGap` and `monotonicGap` ms apart had a sleep between them. */
export function slept(wallGap: number, monotonicGap: number): boolean {
  return wallGap - monotonicGap > SLEPT_MS || wallGap > GAP_MS
}

let wall = 0
let monotonic = 0
let quietUntil = 0
let onWake = () => {}

function check() {
  const w = Date.now()
  const m = performance.now()
  const woke = wall > 0 && slept(w - wall, m - monotonic)
  wall = w
  monotonic = m
  if (!woke) return
  quietUntil = m + QUIET_MS
  onWake()
}

/** Whether the computer just woke and nobody has clicked or pressed a key since: nothing should start on its own. */
export function justWoke(): boolean {
  check()
  return performance.now() < quietUntil
}

/** Calls `wake` each time the computer wakes from sleep. */
export function watchWake(wake: () => void) {
  onWake = wake
  if (typeof window === 'undefined' || wall > 0) return
  check()
  setInterval(check, TICK_MS)
  document.addEventListener('visibilitychange', check)
  const asked = () => (quietUntil = 0)
  window.addEventListener('pointerdown', asked, true)
  window.addEventListener('keydown', asked, true)
}
