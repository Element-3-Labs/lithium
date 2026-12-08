/**
 * Shows `chosen` and turns the media's other subtitle and caption tracks off. A `<track default>`
 * isn't enough: Firefox picks a default track once per load, so a track added after that (subtitles
 * chosen, turned off, then chosen again) stays disabled and never loads.
 */
export function showOnly(media: { textTracks: ArrayLike<TextTrack> }, chosen: TextTrack) {
  for (const track of Array.from(media.textTracks)) {
    if (track !== chosen && track.mode !== 'disabled' && (track.kind === 'subtitles' || track.kind === 'captions')) track.mode = 'disabled'
  }
  if (chosen.mode !== 'showing') chosen.mode = 'showing'
}
