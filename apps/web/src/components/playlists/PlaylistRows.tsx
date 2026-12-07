import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import PosterTile from '@/components/PosterTile'
import Row from '@/components/Row'
import { Button } from '@/components/ui/button'
import { homeSections } from '@/lib/homeSections'
import { Link } from '@/lib/nav'
import { playlistPath, usePlaylists } from '@/lib/playlists'
import { playNow, toEntries } from '@/lib/queue'
import { api, useServers } from '@/lib/servers'
import { titleRef } from '@/lib/titles'

type Item = Schemas['Item']
type Shown = { server: string; playlist: Schemas['HomePlaylist'] }

/** Home rows for the playlists the person shows there (from every server), with "Show all". */
export default function PlaylistRows({ onFeature }: { onFeature?: (item: Item | null, server: string) => void }) {
  const servers = useServers()
  const all = usePlaylists()
  const { perRow } = homeSections.use()
  const [rows, setRows] = useState<Shown[]>([])
  // Reloads when what's on Home, or a playlist on it, changes.
  const onHome = servers
    .flatMap((s) => (all[s.key] ?? []).filter((p) => p.on_home).map((p) => `${s.key}:${p.id}:${p.updated_at}`))
    .join(' ')
  useEffect(() => {
    let live = true
    if (!onHome) return setRows([])
    void Promise.all(
      servers.map((server) =>
        unwrap(api(server.key).GET('/api/v1/home', { params: { query: { sections: 'playlists', limit: perRow } } })).then(
          (home) => (home.playlists ?? []).map((playlist) => ({ server: server.key, playlist })),
          () => [],
        ),
      ),
    ).then((lists) => live && setRows(lists.flat()))
    return () => {
      live = false
    }
  }, [onHome, perRow])

  return rows.map(({ server, playlist }) => (
    <Row
      key={`${server}:${playlist.id}`}
      id={`playlist-${server}-${playlist.id}`}
      title={playlist.name}
      more={
        <div className="flex items-center gap-4">
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Play ${playlist.name}`}
            onClick={() =>
              void unwrap(api(server).GET('/api/v1/playlists/{id}/playable', { params: { path: { id: playlist.id }, query: { shuffle: false } } })).then((found) =>
                playNow(toEntries(server, found)),
              )
            }
          >
            <Play /> Play
          </Button>
          <Link to={playlistPath(server, playlist.id)} className="text-sm text-muted-foreground hover:text-foreground">
            Show all
          </Link>
        </div>
      }
      tiles={playlist.items.map((item) => (
        <PosterTile key={titleRef(item, server)} item={item} server={server} onFeature={onFeature} />
      ))}
    />
  ))
}
