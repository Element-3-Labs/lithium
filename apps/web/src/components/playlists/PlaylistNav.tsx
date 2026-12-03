import { ListMusic, Plus } from "lucide-react";
import { useLocation } from "react-router";
import PlaylistCover from "@/components/playlists/PlaylistCover";
import PlaylistMenu from "@/components/playlists/PlaylistMenu";
import { Link } from "@/lib/nav";
import { playlistPath, usePlaylists } from "@/lib/playlists";
import { useServers } from "@/lib/servers";
import { cn } from "@/lib/utils";

const row =
  "flex items-center gap-3 rounded-md px-3 py-2 text-[0.95rem] text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground";
const current = "bg-surface-raised font-medium text-foreground";

/** The sidebar's playlists: the ones pinned (Favorites and Later first), with what's new in shared ones. */
export default function PlaylistNav({
  onNavigate,
}: {
  onNavigate?: () => void;
}) {
  const servers = useServers();
  const all = usePlaylists();
  const { pathname } = useLocation();
  const several = servers.length > 1;
  const pinned = servers.flatMap((server) =>
    (all[server.key] ?? [])
      .filter((p) => p.pinned)
      .map((p) => ({ server, playlist: p })),
  );
  if (!servers.length) return null;
  return (
    <div
      className="mt-6 flex flex-col gap-1"
      role="group"
      aria-label="Playlists"
    >
      <div className="flex items-center">
        <Link
          to="/playlists"
          className={cn(row, "flex-1", pathname === "/playlists" && current)}
          aria-current={pathname === "/playlists" ? "page" : undefined}
          onClick={onNavigate}
        >
          <ListMusic
            className={cn(
              "size-5",
              pathname === "/playlists" && "text-primary",
            )}
          />
          Playlists
        </Link>
        <Link
          to="/playlists?new=1"
          aria-label="New playlist"
          className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
          onClick={onNavigate}
        >
          <Plus className="size-4" />
        </Link>
      </div>
      {pinned.map(({ server, playlist }) => {
        const to = playlistPath(server.key, playlist.id);
        return (
          <PlaylistMenu key={to} server={server.key} playlist={playlist}>
            <Link
              to={to}
              className={cn(row, "py-1.5 pl-4", pathname === to && current)}
              aria-current={pathname === to ? "page" : undefined}
              onClick={onNavigate}
            >
              <PlaylistCover
                server={server.key}
                covers={playlist.covers}
                kind={playlist.kind}
                className="size-6 flex-none rounded"
              />
              <span className="min-w-0 flex-1 truncate text-sm">
                {playlist.name}
                {several && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {server.name}
                  </span>
                )}
              </span>
              {/* What others added since it was last opened: a quiet dot, the count for screen readers. */}
              {playlist.unseen > 0 && (
                <span
                  role="img"
                  className="size-1.5 flex-none rounded-full bg-primary"
                  aria-label={`${playlist.unseen} new`}
                />
              )}
            </Link>
          </PlaylistMenu>
        );
      })}
    </div>
  );
}
