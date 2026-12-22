import { ChevronDown, Library, ListMusic, Plus } from 'lucide-react'
import { useLocation } from 'react-router'
import PlaylistCover, { PLAYLIST_ICONS } from '@/components/playlists/PlaylistCover'
import PlaylistMenu from '@/components/playlists/PlaylistMenu'
import { Link } from '@/lib/nav'
import { playlistPath, usePlaylists } from '@/lib/playlists'
import { useServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

const row = 'flex items-center gap-3 rounded-md px-3 py-2 [@media(max-height:56rem)]:py-1.5 text-[0.95rem] text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground'
const current = 'bg-surface-raised font-medium text-foreground'

/** Pinned playlists shown before "All playlists". */
const SHOWN = 3

/**
 * The sidebar's playlists, folding: the ones pinned (Favorites and Later first, at most three), with
 * what's new in shared ones, then "All playlists".
 */
export default function PlaylistNav({ onNavigate, open = true, onOpenChange }: { onNavigate?: () => void; open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const servers = useServers()
  const all = usePlaylists()
  const { pathname } = useLocation()
  const several = servers.length > 1
  const pinned = servers.flatMap((server) => (all[server.key] ?? []).filter((p) => p.pinned).map((p) => ({ server, playlist: p })))
  if (!servers.length) return null
  return (
    <div className="mt-4 flex flex-col gap-0.5" role="group" aria-label="Playlists" data-nav-playlists>
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onOpenChange?.(!open)}
          className="flex flex-1 items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase hover:bg-foreground/10 hover:text-foreground"
        >
          Playlists
          <ChevronDown className={cn('size-3.5 transition-transform motion-reduce:transition-none', !open && '-rotate-90')} aria-hidden="true" />
        </button>
        <Link to="/playlists?new=1" aria-label="New playlist" className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground" onClick={onNavigate}>
          <Plus className="size-4" />
        </Link>
      </div>
      {open && pinned.slice(0, SHOWN).map(({ server, playlist }) => {
        const to = playlistPath(server.key, playlist.id)
        return (
          <PlaylistMenu key={to} server={server.key} playlist={playlist}>
          <Link to={to} className={cn(row, pathname === to && current)} aria-current={pathname === to ? 'page' : undefined} onClick={onNavigate}>
            {/* On the libraries' grid: its covers in an icon's place, else its kind's icon. */}
            {playlist.covers.length ? <PlaylistCover server={server.key} covers={playlist.covers} kind={playlist.kind} className="size-5 flex-none rounded-[4px]" /> : <KindIcon kind={playlist.kind} />}
            <span className="min-w-0 flex-1 truncate">
              {playlist.name}
              {several && <span className="text-muted-foreground"> · {server.name}</span>}
            </span>
            {/* What others added since it was last opened: a quiet dot, the count for screen readers. */}
            {playlist.unseen > 0 && <span role="img" className="size-1.5 flex-none rounded-full bg-primary" aria-label={`${playlist.unseen} new`} />}
          </Link>
          </PlaylistMenu>
        )
      })}
      {open && (
        <Link to="/playlists" className={cn(row, pathname === '/playlists' && current)} aria-current={pathname === '/playlists' ? 'page' : undefined} onClick={onNavigate}>
          <Library className="size-5 flex-none" aria-hidden />
          <span className="min-w-0 truncate">{pinned.length > SHOWN ? `All playlists · ${pinned.length - SHOWN} more` : 'All playlists'}</span>
        </Link>
      )}
    </div>
  )
}

function KindIcon({ kind }: { kind: string }) {
  const Icon = PLAYLIST_ICONS[kind as keyof typeof PLAYLIST_ICONS] ?? ListMusic
  return <Icon className="size-5 flex-none" aria-hidden />
}
