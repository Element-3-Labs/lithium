import { albumHue, hslHex } from './albumColor'

/**
 * "Vinyl" in the full-screen player: the cover is the round label of a record, whose grooves fill the screen. It turns
 * with the music, and a tonearm goes from its outer grooves to the label as the song plays. Shared by the web UI and the Apple TV app.
 */

/** A turn of the record (ms): slower than a real one (1.8 s), so that the cover can still be seen. */
export const VINYL_TURN = 6000
/** How long the record takes to start turning, or to stop (ms). */
export const VINYL_SPIN_UP = 1000
/** How much of the cover's square the label takes: the grooves around it are where the head goes. */
export const VINYL_LABEL = 0.78

/** The tonearm, in label radii from the record's middle (y down): what it turns about, on the left above the label, and how far its needle is from there. */
export const ARM = { x: -1.9, y: -1.2, length: 2.544 }
/** Its drawing, level, from what it turns about: the tube, a line bent before the head; and the head. */
export const ARM_TUBE = `M-0.42 0H${ARM.length - 0.62}L${ARM.length - 0.24} -0.075`
export const ARM_HEAD = `M${ARM.length - 0.27} -0.135L${ARM.length - 0.05} -0.075Q${ARM.length + 0.03} -0.045 ${ARM.length + 0.02} 0.01L${ARM.length} 0.055L${ARM.length - 0.29} -0.02Z`
/** How far from the middle the needle is as a song starts, and as it ends: just outside the label. */
export const ARM_FROM = 1.6
export const ARM_TO = 1.2
/** How long the arm takes to swing to another place in the song, or back for the next one (ms); and the turn (degrees, of about 10 in all) from which on it lifts and swings: less, it only creeps on. More than a very short song moves it by from one report of its place to the next. */
export const ARM_SWING = 900
export const ARM_JUMP = 1

/** The arm's angle (degrees, clockwise; 0: level, its head to the right) with its needle `radius` from the middle, above the label. */
function angleAt(radius: number): number {
  const { x, y, length } = ARM
  const away = Math.hypot(x, y)
  const open = Math.acos((length ** 2 + away ** 2 - radius ** 2) / (2 * length * away))
  return ((Math.atan2(-y, -x) - open) * 180) / Math.PI
}
/** The arm's angle `position` seconds into a song of `duration`. At the start for one without a known end (a live station). */
export function armAngle(position: number, duration: number): number {
  const part = duration > 0 && Number.isFinite(duration) ? Math.min(1, Math.max(0, position / duration)) : 0
  return angleAt(ARM_FROM + (ARM_TO - ARM_FROM) * part)
}

/** The light on the grooves: the album's own hue; none for a white or grey accent (a logo's), Lithium's orange without any. */
export function vinylLight(palette?: { background: string; accent: string } | null): string {
  if (palette) {
    const parts = [1, 3, 5].map((at) => parseInt(palette.accent.slice(at, at + 2), 16))
    if (Math.max(...parts) - Math.min(...parts) < 16) return '#9e9e9e'
  }
  return hslHex(albumHue(palette), 0.55, 0.62)
}
