/**
 * The full player's cover moving like a loudspeaker membrane: from the bass level (RMS of the
 * signal below ~150 Hz, any scale) to the cover's scale. Shared by the web UI and the Apple TV app,
 * so it feels the same everywhere.
 */

/** How far the cover pushes out at a full hit (6 %). */
export const MEMBRANE_SWING = 0.06
/** The spring: stiff enough to punch, a little underdamped so a kick overshoots, then settles. */
const STIFFNESS = 600
const DAMPING = 2 * 0.55 * Math.sqrt(STIFFNESS)
/** Below this level it's silence (a quiet master's hiss shouldn't move the cover). */
const FLOOR = 0.004

export type Membrane = {
  /**
   * One frame: `level` is the bass now (null: nothing to listen to), `dt` the seconds since the
   * last frame. Returns the cover's scale (1 at rest).
   */
  step(level: number | null, dt: number, on: boolean): number
  /** A new song: its loudness is learned again. */
  reset(): void
}

export function createMembrane(): Membrane {
  let peak = FLOOR
  let average = 0
  let x = 0
  let velocity = 0
  let amount = 0
  return {
    step(level, dt, on) {
      dt = Math.min(Math.max(dt, 0), 1 / 30)
      const heard = level != null && Number.isFinite(level) ? Math.max(level, 0) : 0
      // The loudest lately (falling over a few seconds) and the bass's usual level (half a second):
      // a hit is how far the level rises above what usually plays, against the loudest, so quiet
      // and loud masters move alike, and a steady bass line doesn't hold the cover out.
      peak = Math.max(heard, FLOOR, peak * Math.exp(-dt / 4))
      average += (heard - average) * (1 - Math.exp(-dt / 0.5))
      const drive = heard <= FLOOR ? 0 : Math.min(Math.max((heard - 0.85 * average) / peak, 0), 1)
      velocity += (STIFFNESS * (drive - x) - DAMPING * velocity) * dt
      x += velocity * dt
      // On, off, paused, playing: the motion eases in and out (~300 ms) instead of snapping.
      amount += ((on && level != null ? 1 : 0) - amount) * (1 - Math.exp(-dt / 0.1))
      return Math.min(Math.max(1 + MEMBRANE_SWING * x * amount, 1 - MEMBRANE_SWING / 3), 1 + MEMBRANE_SWING)
    },
    reset() {
      peak = FLOOR
      average = 0
    },
  }
}
