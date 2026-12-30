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
  /** Which clock the drums are on: the song's (also while it's being read), or the page's. */
  let own = true
  const afresh = () => {
    finder.reset()
    jumped = true
  }
  audio.addEventListener('seeking', afresh)
  return {
    /** The drums known, the time on their clock, and whether that jumped since the last frame. */
    at(now: number, dt: number) {
      const heard = audio.currentTime
      place += dt
      if (heard !== said) place = Math.abs(heard - place) > 0.1 ? heard : place + (heard - place) * 0.1
      said = heard
      const level = drums === null ? hearing?.level() : null
      if (level != null) finder.hear(level, now)
      const was = own
      own = drums !== null
      const result = { beat: drums ?? finder.beat(), place: own ? place : now, jumped: jumped || own !== was }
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
