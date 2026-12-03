import { unwrap } from "@lithium/core";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import Choice from "@/components/Choice";
import KindPicker from "@/components/playlists/KindPicker";
import PlaylistCover from "@/components/playlists/PlaylistCover";
import PlaylistMenu from "@/components/playlists/PlaylistMenu";
import RuleEditor, {
  NEW_RULES,
  type SmartRules,
} from "@/components/playlists/RuleEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTitle } from "@/lib/head";
import { Link, useNav } from "@/lib/nav";
import { loadPlaylists, playlistPath, usePlaylists } from "@/lib/playlists";
import { api, useServers } from "@/lib/servers";
import { cn } from "@/lib/utils";

const pill =
  "rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground";
const pillOn = "bg-surface-raised font-medium text-foreground";

/** Every playlist the person has or shares, as covers; a new one from here. */
export default function Page() {
  useTitle("Playlists · Lithium");
  const servers = useServers();
  const all = usePlaylists();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<"all" | "mine" | "shared">("all");
  const [query, setQuery] = useState("");
  const creating = params.has("new");
  const matches = (name: string) =>
    name.toLowerCase().includes(query.trim().toLowerCase());

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">Playlists</h1>
          <p className="text-muted-foreground">
            Your playlists, and the ones people share with you.
          </p>
        </div>
        {!creating && (
          <Button
            size="lg"
            onClick={() => setParams({ new: "1" }, { replace: true })}
          >
            <Plus /> New playlist
          </Button>
        )}
      </header>
      {creating && (
        <NewPlaylist onDone={() => setParams({}, { replace: true })} />
      )}
      <div className="flex flex-wrap items-center gap-4">
        <nav aria-label="Whose" className="flex gap-2">
          {(["all", "mine", "shared"] as const).map((t) => (
            <button
              key={t}
              type="button"
              className={cn(pill, tab === t && pillOn)}
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
            >
              {{ all: "All", mine: "Mine", shared: "Shared with me" }[t]}
            </button>
          ))}
        </nav>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a playlist"
          aria-label="Find a playlist"
          className="h-10 max-w-xs"
        />
      </div>
      {servers.map((server) => {
        const list = (all[server.key] ?? []).filter(
          (p) =>
            matches(p.name) &&
            (tab === "all" || (tab === "mine") === (p.role === "owner")),
        );
        return (
          <section
            key={server.key}
            aria-label={server.name || "Playlists"}
            className="flex flex-col gap-4"
          >
            {servers.length > 1 && (
              <h2 className="text-xl font-semibold">
                {server.name || "Unnamed server"}
              </h2>
            )}
            {list.length ? (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-x-6 gap-y-8">
                {list.map((p) => (
                  <li key={p.id}>
                    <PlaylistMenu server={server.key} playlist={p}>
                      <Link
                        to={playlistPath(server.key, p.id)}
                        className="group flex flex-col gap-3 rounded-lg outline-none"
                      >
                        <span className="relative block rounded-lg transition-transform group-hover:scale-[1.03] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid">
                          <PlaylistCover
                            server={server.key}
                            covers={p.covers}
                            kind={p.kind}
                            className="w-full shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)]"
                          />
                          {p.unseen > 0 && (
                            <span className="absolute top-2 right-2 rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">
                              {p.unseen} new
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 px-0.5">
                          <span className="block truncate font-medium">
                            {p.name}
                          </span>
                          <span className="block truncate text-sm text-muted-foreground">
                            {p.item_count}{" "}
                            {p.item_count === 1 ? "item" : "items"}
                            {p.role !== "owner" && ` · ${p.owner_name}’s`}
                          </span>
                        </span>
                      </Link>
                    </PlaylistMenu>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                {query
                  ? "No playlist by that name."
                  : tab === "shared"
                    ? "Nobody shares a playlist with you yet."
                    : "No playlists yet."}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Name, what it takes, and on which server: then its page. */
function NewPlaylist({ onDone }: { onDone: () => void }) {
  const servers = useServers();
  const navigate = useNav();
  const [server, setServer] = useState(servers[0]?.key ?? "");
  const [name, setName] = useState("");
  const [kinds, setKinds] = useState<string[] | null>(null);
  // A smart playlist fills itself from rules instead of what people add.
  const [rules, setRules] = useState<SmartRules | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create() {
    setBusy(true);
    setError("");
    try {
      const created = await unwrap(
        api(server).POST("/api/v1/playlists", {
          body: rules ? { name, rules } : { name, allowed_kinds: kinds },
        }),
      );
      loadPlaylists(server);
      onDone();
      navigate(playlistPath(server, created.id));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <form
      className="flex max-w-2xl flex-col gap-5 rounded-xl bg-surface p-6"
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <h2 className="text-lg font-semibold">New playlist</h2>
      <Input
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Its name"
        aria-label="Playlist name"
        maxLength={100}
        required
        className="h-11"
      />
      {servers.length > 1 && (
        <Choice
          aria-label="Server"
          value={server}
          onChange={setServer}
          options={servers.map((s) => ({
            value: s.key,
            label: s.name || "Unnamed server",
          }))}
        />
      )}
      <nav aria-label="Kind of playlist" className="flex gap-2">
        <button
          type="button"
          className={cn(pill, !rules && pillOn)}
          aria-pressed={!rules}
          onClick={() => setRules(null)}
        >
          A list
        </button>
        <button
          type="button"
          className={cn(pill, !!rules && pillOn)}
          aria-pressed={!!rules}
          onClick={() => setRules(rules ?? NEW_RULES)}
        >
          Smart: fills itself
        </button>
      </nav>
      {rules ? (
        <RuleEditor server={server} value={rules} onChange={setRules} />
      ) : (
        <KindPicker value={kinds} onChange={setKinds} />
      )}
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button type="submit" size="lg" disabled={busy || !name.trim()}>
          Create
        </Button>
        <Button type="button" variant="ghost" size="lg" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
