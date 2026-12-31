import { albumHue, hslHex } from './albumColor'

/**
 * "Vinyl" in the full-screen player: the cover is the round label of a record, whose grooves fill the screen. It turns
 * with the music. Shared by the web UI and the Apple TV app.
 */

/** A turn of the record (ms): slower than a real one (1.8 s), so that the cover can still be seen. */
export const VINYL_TURN = 6000
/** How long the record takes to start turning, or to stop (ms). */
export const VINYL_SPIN_UP = 1000
/** How much of the cover's square the label takes: the rest is grooves. */
export const VINYL_LABEL = 0.78

/** The light on the grooves: the album's own hue; none for a white or grey accent (a logo's), Lithium's orange without any. */
export function vinylLight(palette?: { background: string; accent: string } | null): string {
  if (palette) {
    const parts = [1, 3, 5].map((at) => parseInt(palette.accent.slice(at, at + 2), 16))
    if (Math.max(...parts) - Math.min(...parts) < 16) return '#9e9e9e'
  }
  return hslHex(albumHue(palette), 0.55, 0.62)
}
