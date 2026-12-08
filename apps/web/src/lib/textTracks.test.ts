import { describe, expect, it } from 'vitest'
import { showOnly } from './textTracks'

const track = (kind: string, mode: TextTrackMode) => ({ kind, mode }) as TextTrack

describe('showOnly', () => {
  it('shows a disabled track, as Firefox leaves a track added after the first load', () => {
    const chosen = track('subtitles', 'disabled')
    showOnly({ textTracks: [chosen] }, chosen)
    expect(chosen.mode).toBe('showing')
  })

  it('turns the other subtitle and caption tracks off, and leaves metadata tracks alone', () => {
    const chosen = track('subtitles', 'disabled')
    const other = track('subtitles', 'showing')
    const captions = track('captions', 'hidden')
    const metadata = track('metadata', 'hidden')
    showOnly({ textTracks: [other, captions, metadata, chosen] }, chosen)
    expect([chosen.mode, other.mode, captions.mode, metadata.mode]).toEqual(['showing', 'disabled', 'disabled', 'hidden'])
  })
})
