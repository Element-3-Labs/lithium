import { unwrap } from "@lithium/core";
import {
  ExternalLink,
  House,
  ListEnd,
  LogOut,
  Pencil,
  Pin,
  PinOff,
  Play,
  Share2,
  Shuffle,
  Trash2,
} from "lucide-react";
import { type ReactElement, useState } from "react";
import { useLocation } from "react-router";
import { toast } from "sonner";
import { ItemContextMenu, type MenuAction } from "@/components/ItemMenu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useNav } from "@/lib/nav";
import {
  can,
  loadPlaylists,
  playlistPath,
  type PlaylistSummary,
} from "@/lib/playlists";
import { addToQueue, playNow, toEntries } from "@/lib/queue";
import { api, useServers } from "@/lib/servers";

/**
 * A playlist's right-click (or long-press) menu where it's listed (the Playlists page, the sidebar):
 * play it, show it on Home or in the sidebar, and, as its owner, share, edit or delete it.
 */
export default function PlaylistMenu({
  server,
  playlist,
  children,
}: {
  server: string;
  playlist: PlaylistSummary;
  children: ReactElement;
}) {
  const [confirm, setConfirm] = useState<"delete" | "leave" | null>(null);
  const me = useServers().find((s) => s.key === server)?.user;
  const navigate = useNav();
  const { pathname } = useLocation();
  const client = api(server);
  const path = { params: { path: { id: playlist.id } } };
  const page = playlistPath(server, playlist.id);
  const builtin = playlist.kind === "favorites" || playlist.kind === "later";
  const owner = playlist.role === "owner";

  async function run(work: Promise<unknown>) {
    try {
      await work;
    } catch (e) {
      toast.error((e as Error).message);
    }
    loadPlaylists(server);
  }
  const play = (shuffle: boolean, add = false) =>
    void run(
      unwrap(
        client.GET("/api/v1/playlists/{id}/playable", {
          params: { path: { id: playlist.id }, query: { shuffle } },
        }),
      ).then((songs) => {
        if (!songs.length)
          return toast(`${playlist.name} has nothing to play yet.`);
        if (add) addToQueue(toEntries(server, songs));
        else playNow(toEntries(server, songs));
      }),
    );
  const setMine = (body: { pinned?: boolean; on_home?: boolean }) =>
    void run(
      unwrap(client.PATCH("/api/v1/playlists/{id}/me", { ...path, body })),
    );

  const actions: MenuAction[] = [
    { label: "Open", icon: ExternalLink, onSelect: () => navigate(page) },
    { label: "Play", icon: Play, onSelect: () => play(false), group: true },
    { label: "Shuffle", icon: Shuffle, onSelect: () => play(true) },
    { label: "Add to queue", icon: ListEnd, onSelect: () => play(false, true) },
    {
      label: playlist.on_home ? "Remove from Home" : "Show on Home",
      icon: House,
      onSelect: () => setMine({ on_home: !playlist.on_home }),
      group: true,
    },
    playlist.pinned
      ? {
          label: "Remove from sidebar",
          icon: PinOff,
          onSelect: () => setMine({ pinned: false }),
        }
      : {
          label: "Pin to sidebar",
          icon: Pin,
          onSelect: () => setMine({ pinned: true }),
        },
    // The playlist's page has these dialogs: it opens with the one asked for.
    ...(can(playlist.role, "manage") && !builtin
      ? [
          {
            label: "Share…",
            icon: Share2,
            onSelect: () => navigate(`${page}?dialog=share`),
            group: true,
          },
          {
            label: "Edit details…",
            icon: Pencil,
            onSelect: () => navigate(`${page}?dialog=edit`),
          },
        ]
      : []),
    ...(!owner
      ? [
          {
            label: "Leave…",
            icon: LogOut,
            onSelect: () => setConfirm("leave"),
            group: true,
          },
        ]
      : []),
    ...(owner && !builtin
      ? [
          {
            label: "Delete…",
            icon: Trash2,
            onSelect: () => setConfirm("delete"),
            group: true,
          },
        ]
      : []),
  ];

  async function remove() {
    try {
      if (confirm === "delete")
        await unwrap(client.DELETE("/api/v1/playlists/{id}", path));
      else
        await unwrap(
          client.DELETE("/api/v1/playlists/{id}/members/{user_id}", {
            params: { path: { id: playlist.id, user_id: me!.id } },
          }),
        );
      loadPlaylists(server);
      // Gone from under the person: back to the list.
      if (pathname === page) navigate("/playlists");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <>
      <ItemContextMenu actions={actions}>{children}</ItemContextMenu>
      <AlertDialog
        open={!!confirm}
        onOpenChange={(open) => !open && setConfirm(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === "delete"
                ? `Delete ${playlist.name}?`
                : `Leave ${playlist.name}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "delete"
                ? "It goes for everyone it’s shared with. The media stays in the libraries."
                : `You won’t see it any more unless ${playlist.owner_name} shares it again.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>
              {confirm === "delete" ? "Delete" : "Leave"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
