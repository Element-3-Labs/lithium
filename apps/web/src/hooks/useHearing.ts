import { useEffect, useRef } from 'react'
import { hearSpectrum } from '@/lib/membrane'

/** Listens to all of `audio`'s sound while it plays, anew for each `song`: its bands, in a ref to read at each frame (null: it can't be heard). */
export function useHearing(audio: HTMLMediaElement | null | undefined, playing: boolean, song?: string | number) {
  const hearing = useRef<ReturnType<typeof hearSpectrum>>(null)
  useEffect(() => {
    if (!audio || !playing) return
    const hear = () => {
      hearing.current?.stop()
      hearing.current = hearSpectrum(audio)
    }
    hear()
    // Its address may only be known (HLS or not) once it loads.
    audio.addEventListener('loadedmetadata', hear)
    return () => {
      audio.removeEventListener('loadedmetadata', hear)
      hearing.current?.stop()
      hearing.current = null
    }
  }, [audio, playing, song])
  return hearing
}
