import { useEffect } from 'react'
import MediaPlayer from '@/components/MediaPlayer'
import { castControl, incoming, useCasting } from '@/lib/cast'

/** Casting on this device: what another device cast here plays full screen, as its caster. */
export default function CastReceiver() {
  useCasting()
  const cast = incoming.use()
  useEffect(() => {
    // What was playing here gives way to the cast (the title page's player, the music bar).
    if (cast) document.querySelectorAll<HTMLMediaElement>('video, audio').forEach((media) => media.pause())
  }, [cast?.grant])
  if (!cast) return null
  return (
    <MediaPlayer
      key={cast.grant}
      cast={cast}
      server={cast.server}
      meta={{ title: cast.item.title, poster: cast.item.poster_url }}
      controlRef={castControl}
      onClose={() => {
        castControl.current = null
        incoming.set(null)
      }}
    />
  )
}
