import type { Schemas } from '@lithium/api-client'
import { toEntries, unwrap } from '@lithium/core'
import { Disc3, ListEnd, ListPlus, MicVocal, Play } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { MenuAction } from '@/components/ItemMenu'
import PosterTile from '@/components/PosterTile'
import AlbumGrid from '@/components/title/AlbumGrid'
import TrackList from '@/components/title/TrackList'
import { useNav } from '@/lib/nav'
import { addToQueue, isCurrent, playNext, playNow, queue } from '@/lib/queue'
import { api } from '@/lib/servers'
import { soundActions } from '@/lib/sonic'

/**
 * An artist's or album's "Sounds like this": the songs and artists nearest its sound, once the
 * server has listened to it (nothing shows before, or when it found nothing).
 */
export default function SoundsLike({ server, id }: { server: string; id: number }) {
  const [found, setFound] = useState<Schemas['SoundsLike'] | null>(null)
  const playing = queue.use()
  const navigate = useNav()
  useEffect(() => {
    setFound(null)
    unwrap(api(server).GET('/api/v1/items/{id}/sounds-like', { params: { path: { id }, query: { limit: 10 } } }))
      .then(setFound)
      .catch(() => setFound(null))
  }, [server, id])
  const songs = useMemo(() => toEntries(server, found?.tracks ?? []), [found, server])
  if (!found?.analyzed || (!found.tracks.length && !found.artists.length)) return null

  const go = (to: number | null | undefined, label: string, icon: MenuAction['icon']): MenuAction[] => (to == null ? [] : [{ label, icon, onSelect: () => navigate(`/title/s-${server}-${to}`) }])
  const actions = (index: number): MenuAction[] => {
    const song = found.tracks[index]!
    const entry = songs[index]!
    return [
      { label: 'Play from here', icon: Play, onSelect: () => playNow(songs, index) },
      { label: 'Play next', icon: ListPlus, onSelect: () => playNext([{ ...entry, key: `${entry.key}+${Date.now()}` }]) },
      { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue([{ ...entry, key: `${entry.key}+${Date.now()}` }]) },
      ...soundActions(server, song),
      ...go(song.album_id, 'Go to album', Disc3).map((a) => ({ ...a, group: true })),
      ...go(song.artist_id, 'Go to artist', MicVocal),
    ]
  }
  const at = songs.findIndex((s) => isCurrent(playing, s))
  return (
    <section aria-labelledby="sounds-like" className="flex flex-col gap-6">
      <h2 id="sounds-like" className="text-2xl font-semibold tracking-tight">
        Sounds like this
      </h2>
      {songs.length > 0 && (
        <TrackList
          rows={songs.map((s, i) => ({ key: s.key, number: i + 1, title: s.item.title, length: s.item.length, line: [s.artist, s.album].filter(Boolean).join(' · ') }))}
          current={at < 0 ? null : at}
          sounding={!playing?.paused}
          onActivate={(index) => playNow(songs, index)}
          actions={actions}
        />
      )}
      {found.artists.length > 0 && (
        <>
          <h3 className="text-lg font-semibold">Artists that sound alike</h3>
          <AlbumGrid>
            {found.artists.map((artist) => (
              <PosterTile key={artist.id} item={artist} server={server} reference={`s-${server}-${artist.id}`} />
            ))}
          </AlbumGrid>
        </>
      )}
    </section>
  )
}
