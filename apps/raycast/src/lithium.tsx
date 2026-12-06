import { Action, ActionPanel, Icon, List, useNavigation, Keyboard } from "@raycast/api";
import { type AppPlaying, catalog, type Command, findCommands } from "@lithium/core";
import { useEffect, useState } from "react";
import { CatalogList } from "./catalog";
import { chooseApp, loadCtx, loadServers, listApps, type OpenApp } from "./servers";
import ManageServers from "./manage-servers";

/** Where an app's own action goes: a page to open, something to do, or what's open there. */
const groupOf = (id: string) =>
  id.startsWith("go:") || id.startsWith("view:")
    ? "Go to"
    : id.startsWith("do:") || id.startsWith("switch:")
      ? "Actions"
      : "Here";

/**
 * The palette from outside: the catalog (the player, the library, each server you run), the open
 * app's own actions, and titles for what's typed.
 */
export default function Command() {
  const [key, setKey] = useState(0);
  const common = (
    <>
      <Action.Push
        title="Control Another App"
        icon={Icon.Devices}
        shortcut={{ modifiers: ["cmd", "shift"], key: "a" }}
        target={<AppPicker onChosen={() => setKey((k) => k + 1)} />}
      />
      <Action.Push
        title="Manage Servers"
        icon={Icon.HardDrive}
        shortcut={Keyboard.Shortcut.Common.Duplicate}
        target={<ManageServers />}
      />
    </>
  );
  return (
    <CatalogList
      key={key}
      title="Lithium"
      placeholder="Search titles, pages and actions"
      closeOnRun
      common={common}
      empty={{
        title: "Nothing to do here",
        description: "Add a server with Manage Servers (⌘⇧S), and open Lithium on a device.",
      }}
      found={(c) => /^(title|request|want):/.test(c.id)}
      load={async (query) => {
        const ctx = await loadCtx();
        const playing = (ctx.open?.report?.playing as AppPlaying | null | undefined) ?? null;
        const rows = catalog(ctx, playing);
        const labels = new Set(rows.map((r) => r.label));
        const own: Command[] = (ctx.open?.report?.actions ?? [])
          .filter((a) => !labels.has(a.label))
          .map((a) => ({
            id: `app:${a.id}`,
            group: groupOf(a.id),
            label: a.label,
            icon: groupOf(a.id) === "Go to" ? "open" : "play",
            closes: true,
            run: () => ctx.app!.send({ type: "action", id: a.id }),
          }));
        const titles = query.trim().length >= 2 ? await findCommands(ctx, query) : [];
        return [
          ...rows.filter((r) => r.group === "Playback"),
          ...titles,
          ...own.filter((r) => r.group === "Here"),
          ...rows.filter((r) => r.group !== "Playback"),
          ...own.filter((r) => r.group !== "Here"),
        ];
      }}
    />
  );
}

/** The person's open apps on every server; choosing one makes it the one Raycast controls. */
function AppPicker({ onChosen }: { onChosen: () => void }) {
  const { pop } = useNavigation();
  const [apps, setApps] = useState<{ server: { key: string; name: string }; app: OpenApp }[] | null>(null);
  useEffect(() => {
    loadServers()
      .then(listApps)
      .then(setApps, () => setApps([]));
  }, []);
  const servers = [...new Set((apps ?? []).map((a) => a.server.name))];
  return (
    <List isLoading={!apps} navigationTitle="Control Another App">
      <List.EmptyView
        title="No Lithium app is open"
        description="Open Lithium on a device signed in to one of your servers."
      />
      {servers.map((name) => (
        <List.Section key={name} title={servers.length > 1 ? name : undefined}>
          {apps!
            .filter((a) => a.server.name === name)
            .map(({ server, app }) => (
              <List.Item
                key={`${server.key}:${app.id}`}
                title={app.device}
                subtitle={
                  app.report?.playing
                    ? `${app.report.playing.paused ? "Paused" : "Playing"} ${app.report.playing.title}`
                    : (app.report?.title ?? undefined)
                }
                accessories={[
                  {
                    text: app.mine
                      ? (app.report?.platform ?? undefined)
                      : `${app.person} · ${app.report?.platform ?? ""}`,
                  },
                ]}
                icon={
                  app.report?.platform === "tv"
                    ? Icon.Monitor
                    : app.report?.platform === "desktop"
                      ? Icon.Desktop
                      : Icon.Globe
                }
                actions={
                  <ActionPanel>
                    <Action
                      title="Control This App"
                      icon={Icon.CheckCircle}
                      onAction={async () => {
                        await chooseApp(server.key, app.id);
                        onChosen();
                        pop();
                      }}
                    />
                  </ActionPanel>
                }
              />
            ))}
        </List.Section>
      ))}
    </List>
  );
}
