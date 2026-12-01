import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import MediaPlayer from '@/components/MediaPlayer'
import { music, musicToggle, setPaused, step, stepIndex, stopMusic } from '@/lib/music'
import { api } from '@/lib/servers'

/** The track the music store points at, played in the bar along the bottom of every page. */
export default function MusicBar() {
  const state = music.use()
  const track = state?.queue[state.index]
  const [detail, setDetail] = useState<Schemas['ItemDetail'] | null>(null)

  useEffect(() => {
    setDetail(null)
    // The previous track's player is going: its play/pause no longer applies.
    musicToggle.current = null
    if (!track) return
    let live = true
    unwrap(
      api(track.server).GET('/api/v1/items/{id}', {
        params: { path: { id: track.item.id } },
      }),
    )
      .then((found) => {
        if (!live) return
        if (found.files[0]) return setDetail(found)
        toast.error(`${found.title} has no file to play.`)
        if (!step(1)) stopMusic()
      })
      .catch((e: Error) => live && toast.error(e.message))
    return () => {
      live = false
    }
  }, [track?.server, track?.item.id])

  if (!state || !track || !detail) return null
  const next = stepIndex(state.queue.length, state.index, 1)
  const following = next == null ? undefined : state.queue[next]
  return (
    <MediaPlayer
      key={`${track.server}-${detail.id}`}
      item={detail}
      fileId={detail.files[0]!.id}
      server={track.server}
      meta={{
        title: detail.title,
        subtitle: state.subtitle,
        poster: detail.poster_url ?? state.poster,
      }}
      next={
        following && {
          label: 'Next',
          title: following.item.title,
          server: following.server,
          play: () => step(1),
        }
      }
      previous={stepIndex(state.queue.length, state.index, -1) == null ? undefined : () => step(-1)}
      onPausedChange={setPaused}
      toggleRef={musicToggle}
      onClose={() => {
        musicToggle.current = null
        stopMusic()
      }}
    />
  )
}
