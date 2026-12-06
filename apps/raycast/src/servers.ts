import { LocalStorage } from "@raycast/api";
import type { Schemas } from "@lithium/api-client";
import {
  ApiError,
  type AppPlaying,
  type CatalogServer,
  createClient,
  type Ctx,
  type Target,
  unwrap,
} from "@lithium/core";
import { hostname } from "node:os";
import { pickApp } from "./pick";

/** A server Raycast reaches, with its own API token (kept in Raycast's encrypted storage). */
export type SavedServer = { url: string; token: string; name: string; key: string };
export type OpenApp = Schemas["OpenApp"] & { report: Schemas["AppReport"] | null };

const SERVERS = "servers";
const CHOSEN = "app";

export async function savedServers(): Promise<SavedServer[]> {
  try {
    return JSON.parse((await LocalStorage.getItem<string>(SERVERS)) ?? "[]") as SavedServer[];
  } catch {
    return [];
  }
}

export const saveServers = (list: SavedServer[]) => LocalStorage.setItem(SERVERS, JSON.stringify(list));

/** Checks an address and token, and names the server as it names itself. */
export async function checkServer(url: string, token: string): Promise<SavedServer> {
  const base = url.trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+/.test(base)) throw new Error("The address starts with http:// or https://");
  const api = createClient(base, token.trim());
  const health = await unwrap(api.GET("/api/v1/health"));
  await unwrap(api.GET("/api/v1/me"));
  return { url: base, token: token.trim(), name: health.server_name, key: health.public_key };
}

/** Why something failed, in words that say what to do. */
export function explain(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return "The API token isn't valid: make a new one in Lithium, Settings → Agents & API";
    if (e.status === 403) return "The API token can't do that: on servers you run, use the “Run the server” level";
    if (e.status === 404 && /app/i.test(e.message)) return "That app closed";
    if (e.status === 504) return "The app didn't answer";
  }
  return (e as Error).message || "Something went wrong";
}

export class NoServers extends Error {
  constructor() {
    super("Add your Lithium server first: run “Manage Lithium Servers”");
  }
}

/** The saved servers, each with whether the token's person runs it. */
export async function loadServers(): Promise<CatalogServer[]> {
  const saved = await savedServers();
  if (!saved.length) throw new NoServers();
  return Promise.all(
    saved.map(async (s) => {
      const api = createClient(s.url, s.token);
      const role = await unwrap(api.GET("/api/v1/me")).then(
        (me) => me.role,
        () => null,
      );
      return { key: s.key, name: s.name, admin: role === "owner" || role === "admin", api };
    }),
  );
}

/** The person's open apps on every server, each with the server it's reached through. */
export async function listApps(servers: CatalogServer[]): Promise<{ server: CatalogServer; app: OpenApp }[]> {
  const lists = await Promise.all(
    servers.map((server) =>
      unwrap(server.api.GET("/api/v1/apps")).then(
        (apps) => (apps as OpenApp[]).map((app) => ({ server, app })),
        () => [],
      ),
    ),
  );
  return lists.flat();
}

export const chooseApp = (server: string, id: number) => LocalStorage.setItem(CHOSEN, JSON.stringify({ server, id }));

/** The app Raycast controls (see `pickApp`), as the catalog's target. */
export async function loadTarget(servers: CatalogServer[]): Promise<{ target: Target; app: OpenApp } | null> {
  let chosen: { server?: string; id?: number } = {};
  try {
    chosen = JSON.parse((await LocalStorage.getItem<string>(CHOSEN)) ?? "{}");
  } catch {
    // An unreadable choice: pick again.
  }
  const server = servers.find((s) => s.key === chosen.server) ?? servers[0]!;
  const apps = (await listApps([server])).map((a) => a.app);
  const app = pickApp(apps, chosen.id, hostname());
  if (!app) return null;
  const path = { params: { path: { id: app.id } } };
  return {
    app,
    target: {
      server: server.key,
      id: app.id,
      send: async (command) => {
        const result = await unwrap(server.api.POST("/api/v1/apps/{id}/command", { ...path, body: command }));
        if (!result.ok) throw new Error(result.message || "The app couldn't do that");
        return result.message || "Done";
      },
      playing: async () => {
        const now = ((await unwrap(server.api.GET("/api/v1/apps"))) as OpenApp[]).find((a) => a.id === app.id);
        return (now?.report?.playing as AppPlaying | null | undefined) ?? null;
      },
    },
  };
}

type Loaded = Ctx & { open: OpenApp | null };
let cached: { at: number; ctx: Promise<Loaded> } | undefined;

/**
 * Everything a command needs: the servers, and the app to play in (none when no app is open).
 * Kept a few seconds, so typing doesn't ask every server again; `fresh` asks anyway.
 */
export function loadCtx(fresh = false): Promise<Loaded> {
  if (!fresh && cached && Date.now() - cached.at < 5000) return cached.ctx;
  const ctx = (async () => {
    const servers = await loadServers();
    const found = await loadTarget(servers).catch(() => null);
    return { servers, app: found?.target ?? null, open: found?.app ?? null };
  })();
  cached = { at: Date.now(), ctx };
  ctx.catch(() => (cached = undefined));
  return ctx;
}
