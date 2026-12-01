import { unwrap } from '@lithium/core'
import { toast } from 'sonner'
import { Switch } from '@/components/ui/switch'
import { loadPlaylists, usePlaylists } from '@/lib/playlists'
import { api, useServers } from '@/lib/servers'

/** Home settings: which playlists show as rows on Home (theirs, for this person, on every device). */
export default function PlaylistHomeSettings() {
  const servers = useServers()
  const all = usePlaylists()
  const listed = servers.flatMap((s) => (all[s.key] ?? []).map((p) => ({ server: s, playlist: p })))
  if (!listed.length) return null
  return (
    <>
      <h3 className="mt-2 text-sm font-medium text-muted-foreground">Playlists</h3>
      <div className="flex flex-col gap-2">
        {listed.map(({ server, playlist }) => {
          const id = `home-playlist-${server.key}-${playlist.id}`
          return (
            <label key={id} htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4 rounded-lg bg-surface px-5 py-3">
              <span className="min-w-0 truncate">
                {playlist.name}
                {servers.length > 1 && <span className="text-muted-foreground"> · {server.name}</span>}
              </span>
              <Switch
                id={id}
                checked={playlist.on_home}
                onCheckedChange={(on_home) =>
                  void unwrap(api(server.key).PATCH('/api/v1/playlists/{id}/me', { params: { path: { id: playlist.id } }, body: { on_home } })).then(
                    () => loadPlaylists(server.key),
                    (e: Error) => toast.error(e.message),
                  )
                }
              />
            </label>
          )
        })}
      </div>
    </>
  )
}
