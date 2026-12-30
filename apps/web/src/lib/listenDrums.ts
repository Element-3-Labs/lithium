import { type Beat, createBeatFinder } from '@lithium/core'
import { hearBass } from '@/lib/membrane'
import { readAhead, songDrums } from '@/lib/songDrums'

/** The drums of `audio`, at each frame. */
export function listenDrums(audio: HTMLMediaElement) {
  const hearing = hearBass(audio)
  const finder = createBeatFinder()
  /** The song's own, once read; null: it can't be. */
  let drums: Beat | null | undefined
  let live = true
  let endAhead: (() => void) | undefined
  // This song first, then the one waiting to play.
  const read = () =>
    void songDrums(audio).then((read) => {
      if (!live) return
      drums = read
      endAhead = readAhead()
    })
  if (audio.readyState) read()
  else audio.addEventListener('loadedmetadata', read, { once: true })
  // Where the song is: the element says it in steps (the iPhone app's, a few times a second).
  let place = audio.currentTime
  let said = place
  let jumped = false
  /** How far this clock is behind the song, smoothed: it catches up by going a little faster, never by a step. */
  let behind = 0
  /** Since when the element says the same place: it loads, or it's only slow to say. */
  let same = audio.paused || audio.readyState < 3 ? 1 : 0
  /** Which clock the drums are on: the song's (also while it's being read), or the page's. */
  let own = true
  const afresh = () => {
    finder.reset()
    jumped = true
  }
  audio.addEventListener('seeking', afresh)
  return {
    /** The drums known, the time on their clock, whether that jumped since the last frame, and whether the song isn't going: it loads. */
    at(now: number, dt: number) {
      const heard = audio.currentTime
      if (heard !== said) {
        same = 0
        const off = heard - place
        if (Math.abs(off) > 0.25) {
          place = heard
          behind = 0
          jumped = true
        } else behind += (off - behind) * 0.15
      } else same += dt
      // It waits with a song that hasn't started, or that stopped to load.
      if (same < 0.4) {
        const caught = Math.max(-0.08, Math.min(0.08, behind * 2)) * dt
        place += dt + caught
        behind -= caught
      }
      said = heard
      const level = drums === null ? hearing?.level() : null
      if (level != null) finder.hear(level, now)
      const was = own
      own = drums !== null
      const result = { beat: drums ?? finder.beat(), place: own ? place : now, jumped: jumped || own !== was, waiting: same >= 0.4 }
      jumped = false
      return result
    },
    stop() {
      live = false
      endAhead?.()
      audio.removeEventListener('loadedmetadata', read)
      audio.removeEventListener('seeking', afresh)
      hearing?.stop()
    },
  }
}
