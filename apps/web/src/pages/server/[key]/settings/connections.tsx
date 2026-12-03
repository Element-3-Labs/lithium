import type { Schemas } from "@lithium/api-client";
import { unwrap } from "@lithium/core";
import { ChevronDown } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from "react";
import { toast } from "sonner";
import Choice from "@/components/Choice";
import ServerSettingsLayout from "@/components/ServerSettingsLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/connection";
import { useTitle } from "@/lib/head";
import { cn } from "@/lib/utils";
import lidarr from "@/assets/apps/lidarr.svg";
import plex from "@/assets/apps/plex.svg";
import radarr from "@/assets/apps/radarr.svg";
import sonarr from "@/assets/apps/sonarr.svg";

type Connection = Schemas["AppConnection"];
type Kind = Connection["kind"];

const ARR: {
  kind: Exclude<Kind, "plex">;
  name: string;
  library: string;
  what: string;
}[] = [
  {
    kind: "sonarr",
    name: "Sonarr",
    library: "shows",
    what: "Its monitored shows (and seasons)",
  },
  {
    kind: "radarr",
    name: "Radarr",
    library: "movies",
    what: "Its monitored movies",
  },
  {
    kind: "lidarr",
    name: "Lidarr",
    library: "music",
    what: "Its monitored albums",
  },
];

const ICONS: Record<Kind, string> = { plex, sonarr, radarr, lidarr };

const PLEX_SYNC = [
  { key: "watched", label: "Watched and where each person stopped" },
  { key: "history", label: "Play history, with its dates" },
  { key: "playlists", label: "Playlists and collections" },
  { key: "ratings", label: "Ratings" },
] as const;

const COUNT_WORDS: Record<string, string> = {
  added: "added",
  already: "already wanted",
  unmatched: "not in Lithium",
  "watched or resumed": "watched or resumed",
  plays: "plays",
  playlists: "playlists",
  "playlist items": "playlist items",
  ratings: "ratings",
};

/** "35 added · 5 already wanted · 2 not in Lithium" */
function summary(connection: Connection): string {
  const counts = connection.last_result?.counts ?? {};
  const parts = Object.entries(counts).map(
    ([key, n]) => `${n} ${COUNT_WORDS[key] ?? key}`,
  );
  return parts.length ? parts.join(" · ") : "Nothing new.";
}

/** The server's message as a sentence (it sends lowercase fragments). */
const sentence = (text: string) =>
  text.charAt(0).toUpperCase() +
  text.slice(1) +
  (/[.!?]$/.test(text) ? "" : ".");

const when = (at: string) =>
  new Date(at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/** How a connection is doing, in a line (the card's header). */
function statusText(connection: Connection | undefined): string {
  if (!connection) return "Not connected";
  if (connection.syncing) return "Syncing now…";
  if (connection.last_error)
    return `Last sync failed: ${connection.last_error}.`;
  if (connection.last_sync_at)
    return `Synced ${when(connection.last_sync_at)}: ${summary(connection)}`;
  return "Not synced yet. It syncs every hour.";
}

/** One app's card: its icon, name and status; opens to its settings. */
function AppCard({
  kind,
  name,
  connection,
  children,
}: {
  kind: Kind;
  name: string;
  connection: Connection | undefined;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section
      aria-labelledby={`${id}-name`}
      className={cn("rounded-xl bg-surface", open && "lg:col-span-2")}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-body`}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-4 rounded-xl p-5 text-left transition-colors hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <img src={ICONS[kind]} alt="" className="size-10 shrink-0 rounded-lg" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span id={`${id}-name`} className="font-semibold">
            {name}
          </span>
          <span
            className={cn(
              "truncate text-sm",
              connection?.last_error ? "text-warning" : "text-muted-foreground",
            )}
            aria-live="polite"
          >
            {statusText(connection)}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-5 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div id={`${id}-body`} className="flex flex-col gap-4 px-5 pt-1 pb-5">
          {children}
        </div>
      )}
    </section>
  );
}

/** A connection's last titles not found, and its buttons: Test, Sync now, Remove. */
function Actions({
  connection,
  onChange,
}: {
  connection: Connection;
  onChange: () => void;
}) {
  const [tested, setTested] = useState<Schemas["ConnectionTest"] | null>(null);
  const client = api();
  const path = { params: { path: { id: connection.id } } };
  async function remove() {
    await unwrap(client.DELETE("/api/v1/integrations/{id}", path));
    toast(`${connection.name} removed. What it brought stays in Lithium.`);
    onChange();
  }
  return (
    <div className="flex flex-col gap-3">
      {!!connection.last_result?.unmatched.length && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            Not in Lithium ({connection.last_result.unmatched.length})
          </summary>
          <ul className="mt-2 max-h-48 overflow-y-auto pl-4 text-muted-foreground">
            {connection.last_result.unmatched.map((title) => (
              <li key={title}>{title}</li>
            ))}
          </ul>
        </details>
      )}
      {tested && (
        <p
          className={
            tested.error ? "text-sm text-warning" : "text-sm text-success"
          }
        >
          {tested.error ? sentence(tested.error) : `Connected: ${tested.app}`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() =>
            void unwrap(
              client.POST("/api/v1/integrations/{id}/test", path),
            ).then(setTested)
          }
        >
          Test
        </Button>
        <Button
          variant="secondary"
          disabled={connection.syncing}
          onClick={() =>
            void unwrap(
              client.POST("/api/v1/integrations/{id}/sync", path),
            ).then(onChange)
          }
        >
          Sync now
        </Button>
        <Button variant="ghost" onClick={() => void remove()}>
          Remove
        </Button>
      </div>
    </div>
  );
}

/** The Plex playlists and collections to copy; none are chosen on a new connection. */
function PlexPlaylists({
  connection,
  chosen,
  onChoose,
}: {
  connection: Connection;
  chosen: string[] | undefined;
  onChoose: (keys: string[]) => void;
}) {
  const [choices, setChoices] = useState<Schemas["PlexPlaylist"][] | null>(
    null,
  );
  const [error, setError] = useState("");
  useEffect(() => {
    void unwrap(
      api().GET("/api/v1/integrations/{id}/playlists", {
        params: { path: { id: connection.id } },
      }),
    ).then(setChoices, (e: Error) => setError(e.message));
  }, [connection.id]);
  if (error) return <p className="text-sm text-warning">{sentence(error)}</p>;
  if (!choices)
    return (
      <p className="text-sm text-muted-foreground">Reading Plex’s playlists…</p>
    );
  if (!choices.length)
    return (
      <p className="text-sm text-muted-foreground">
        No playlist or collection in Plex for the people above.
      </p>
    );
  // No choice saved (a connection from before the choice existed): all of them.
  const on = new Set(chosen ?? choices.map((c) => c.key));
  const toggle = (key: string, checked: boolean) =>
    onChoose(
      choices
        .map((c) => c.key)
        .filter((k) => (k === key ? checked : on.has(k))),
    );
  return (
    <fieldset className="flex flex-col gap-2 pl-1">
      <legend className="sr-only">Playlists to copy</legend>
      {on.size === 0 && (
        <p className="text-sm text-muted-foreground">
          None chosen yet: no playlist comes over.
        </p>
      )}
      <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {choices.map((choice) => (
          <li key={choice.key}>
            <label className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-foreground/5">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={on.has(choice.key)}
                onChange={(e) => toggle(choice.key, e.target.checked)}
              />
              <span className="min-w-0 flex-1 truncate">{choice.title}</span>
              <span className="shrink-0 text-muted-foreground">
                {choice.collection
                  ? `Collection · ${choice.from}`
                  : choice.from}{" "}
                · {choice.count}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onChoose(choices.map((c) => c.key))}
        >
          All
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onChoose([])}>
          None
        </Button>
      </div>
    </fieldset>
  );
}

/** Plex once connected: map its people to Lithium's, and choose what comes over. */
function PlexSettings({
  connection,
  users,
  onChange,
}: {
  connection: Connection;
  users: Schemas["User"][];
  onChange: () => void;
}) {
  const [people, setPeople] = useState<Schemas["ConnectionPerson"][]>([]);
  const client = api();
  const options = (connection.options ?? {}) as Record<string, unknown>;

  useEffect(() => {
    void unwrap(
      client.GET("/api/v1/integrations/{id}/people", {
        params: { path: { id: connection.id } },
      }),
    ).then(setPeople, () => {});
  }, [connection.id]);

  async function mapPerson(external_id: string, user: string) {
    const user_id = user ? Number(user) : null;
    await unwrap(
      client.PUT("/api/v1/integrations/{id}/people", {
        params: { path: { id: connection.id } },
        body: { external_id, user_id },
      }),
    );
    setPeople((list) =>
      list.map((p) => (p.external_id === external_id ? { ...p, user_id } : p)),
    );
  }

  async function setOption(key: string, value: unknown) {
    await unwrap(
      client.PATCH("/api/v1/integrations/{id}", {
        params: { path: { id: connection.id } },
        body: { options: { ...options, [key]: value } as never },
      }),
    );
    onChange();
  }

  return (
    <>
      <p className="text-sm">
        Connected to <span className="font-medium">{connection.name}</span> at{" "}
        {connection.url}.
      </p>
      {people.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="text-sm font-medium">People</h4>
          {people.map((person) => (
            <label
              key={person.external_id}
              className="flex items-center justify-between gap-4 text-sm"
            >
              <span>{person.external_name}</span>
              <Choice
                className="w-56"
                value={person.user_id == null ? "" : String(person.user_id)}
                onChange={(user) => void mapPerson(person.external_id, user)}
                options={[
                  { value: "", label: "Don’t sync" },
                  ...users
                    .filter((u) => u.kind === "local")
                    .map((u) => ({
                      value: String(u.id),
                      label: u.display_name,
                    })),
                ]}
                aria-label={`Lithium account for ${person.external_name}`}
              />
            </label>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-2">
        <h4 className="text-sm font-medium">What comes over</h4>
        {PLEX_SYNC.map(({ key, label }) => (
          <div key={key} className="flex flex-col gap-2">
            <label className="flex items-center justify-between gap-4 text-sm">
              <span>{label}</span>
              <Switch
                checked={options[key] !== false}
                onCheckedChange={(on) => void setOption(key, on)}
                aria-label={label}
              />
            </label>
            {key === "playlists" && options.playlists !== false && (
              <PlexPlaylists
                // Read again when who's synced changes: each person's playlists are their own.
                key={people.map((p) => p.user_id ?? "").join()}
                connection={connection}
                chosen={options.playlist_keys as string[] | undefined}
                onChoose={(keys) => void setOption("playlist_keys", keys)}
              />
            )}
          </div>
        ))}
      </div>
      <Actions connection={connection} onChange={onChange} />
    </>
  );
}

/** Plex: sign in, then its settings. */
function PlexCard({
  connection,
  users,
  onChange,
}: {
  connection: Connection | undefined;
  users: Schemas["User"][];
  onChange: () => void;
}) {
  const [pin, setPin] = useState<Schemas["PlexSignIn"] | null>(null);
  const client = api();

  // Waits for the sign-in to be approved at Plex.
  useEffect(() => {
    if (!pin) return;
    const every = setInterval(() => {
      void unwrap(
        client.GET("/api/v1/integrations/plex/pin/{id}", {
          params: { path: { id: pin.id }, query: { client_id: pin.client_id } },
        }),
      ).then(
        (made) => {
          if (!made) return;
          setPin(null);
          onChange();
        },
        (e: Error) => {
          setPin(null);
          toast.error(e.message);
        },
      );
    }, 2000);
    return () => clearInterval(every);
  }, [pin?.id]);

  async function signIn() {
    try {
      setPin(await unwrap(client.POST("/api/v1/integrations/plex/pin")));
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <AppCard kind="plex" name="Plex" connection={connection}>
      <p className="text-sm text-muted-foreground">
        Each person’s watched titles, where they stopped, their history,
        playlists and ratings. Collections become shared playlists.
      </p>
      {connection ? (
        <PlexSettings
          connection={connection}
          users={users}
          onChange={onChange}
        />
      ) : pin ? (
        <div className="flex flex-col gap-2 text-sm">
          <p>
            Approve Lithium at Plex:{" "}
            <a
              href={pin.url}
              target="_blank"
              rel="noopener"
              className="text-primary underline underline-offset-4"
            >
              open Plex
            </a>{" "}
            or enter <span className="font-mono font-semibold">{pin.code}</span>{" "}
            at plex.tv/link.
          </p>
          <p className="text-muted-foreground">Waiting for Plex…</p>
        </div>
      ) : (
        <Button className="self-start" onClick={() => void signIn()}>
          Sign in with Plex
        </Button>
      )}
    </AppCard>
  );
}

/** Sonarr, Radarr or Lidarr: its address and key, the library its titles go to, and whether they're searched. */
function ArrCard({
  app,
  connection,
  libraries,
  onChange,
}: {
  app: (typeof ARR)[number];
  connection: Connection | undefined;
  libraries: Schemas["Library"][];
  onChange: () => void;
}) {
  const [url, setUrl] = useState(connection?.url ?? "");
  const [key, setKey] = useState("");
  const options = (connection?.options ?? {}) as {
    library_id?: number;
    search?: boolean;
  };
  const [library, setLibrary] = useState(
    options.library_id ? String(options.library_id) : "",
  );
  const [search, setSearch] = useState(!!options.search);
  const [error, setError] = useState("");
  const client = api();
  const choices = libraries.filter(
    (l) => l.kind === app.library && l.source !== "indexers",
  );

  async function save(e: FormEvent) {
    e.preventDefault();
    setError("");
    // The options are free-form on the server (its schema can't say what they hold).
    const body = {
      url: url.trim(),
      options: {
        library_id: library ? Number(library) : null,
        search,
      } as never,
      ...(key.trim() ? { secret: key.trim() } : {}),
    };
    try {
      if (connection)
        await unwrap(
          client.PATCH("/api/v1/integrations/{id}", {
            params: { path: { id: connection.id } },
            body,
          }),
        );
      else
        await unwrap(
          client.POST("/api/v1/integrations", {
            body: { kind: app.kind, ...body },
          }),
        );
      setKey("");
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <AppCard kind={app.kind} name={app.name} connection={connection}>
      <p className="text-sm text-muted-foreground">
        {app.what} join Lithium’s wanted list, with the quality profile of the
        same name.
      </p>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => void save(e)}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${app.kind}-url`}>Address</Label>
          <Input
            id={`${app.kind}-url`}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://192.168.1.10:7878"
            required
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${app.kind}-key`}>API key</Label>
          <Input
            id={`${app.kind}-key`}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={
              connection?.secret_set
                ? "Saved. Type a new key to replace it."
                : `From ${app.name}: Settings → General`
            }
            required={!connection?.secret_set}
            autoComplete="off"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Into the library</span>
          <Choice
            value={library}
            onChange={setLibrary}
            options={choices.map((l) => ({
              value: String(l.id),
              label: l.name,
            }))}
            placeholder={
              choices.length
                ? "Choose a library"
                : `No ${app.library} library yet`
            }
            aria-label="Into the library"
          />
        </div>
        <label className="flex items-center justify-between gap-4 self-end text-sm">
          <span>Search for them when added</span>
          <Switch
            checked={search}
            onCheckedChange={setSearch}
            aria-label="Search for them when added"
          />
        </label>
        {error && <p className="text-sm text-warning sm:col-span-2">{error}</p>}
        <Button type="submit" className="self-start">
          {connection ? "Save" : `Connect ${app.name}`}
        </Button>
      </form>
      {connection && <Actions connection={connection} onChange={onChange} />}
    </AppCard>
  );
}

export default function Page() {
  useTitle("Connections · Lithium");
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [users, setUsers] = useState<Schemas["User"][]>([]);
  const [libraries, setLibraries] = useState<Schemas["Library"][]>([]);
  const client = api();
  const load = () =>
    void unwrap(client.GET("/api/v1/integrations")).then(setConnections);

  useEffect(() => {
    load();
    void unwrap(client.GET("/api/v1/users")).then(setUsers, () => {});
    void unwrap(client.GET("/api/v1/libraries")).then(setLibraries, () => {});
  }, []);
  // Follows a sync while one runs.
  const syncing = connections?.some((c) => c.syncing);
  useEffect(() => {
    if (!syncing) return;
    const every = setInterval(load, 2000);
    return () => clearInterval(every);
  }, [syncing]);

  const of = (kind: Kind) => connections?.find((c) => c.kind === kind);
  return (
    <ServerSettingsLayout
      title="Connections"
      description="Bring what Plex, Sonarr, Radarr and Lidarr know into Lithium. Lithium reads them every hour and never changes them."
      cards
    >
      {connections && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <PlexCard connection={of("plex")} users={users} onChange={load} />
          {ARR.map((app) => (
            <ArrCard
              key={`${app.kind}-${of(app.kind)?.id ?? "new"}`}
              app={app}
              connection={of(app.kind)}
              libraries={libraries}
              onChange={load}
            />
          ))}
        </div>
      )}
    </ServerSettingsLayout>
  );
}
