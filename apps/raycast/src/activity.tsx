import { Icon, launchCommand, LaunchType, MenuBarExtra } from "@raycast/api";
import { formatSpeed, plural, unwrap } from "@lithium/core";
import type { Schemas } from "@lithium/api-client";
import { useEffect, useState } from "react";
import { loadServers } from "./servers";

type Server = { name: string; stats: Schemas["SystemStats"]; running: number };

/** Each server you run, at a glance: download speed, requests waiting, jobs running. */
export default function Activity() {
  const [servers, setServers] = useState<Server[] | null>(null);
  useEffect(() => {
    void loadServers()
      .then((all) =>
        Promise.all(
          all
            .filter((s) => s.admin)
            .map(async (s) => {
              const [stats, jobs] = await Promise.all([
                unwrap(s.api.GET("/api/v1/stats/system")),
                unwrap(s.api.GET("/api/v1/activity")),
              ]);
              return { name: s.name, stats, running: jobs.jobs.filter((j) => j.state === "running").length };
            }),
        ),
      )
      .then(setServers, () => setServers([]));
  }, []);
  const down = (servers ?? []).reduce((n, s) => n + s.stats.torrents.download_per_second, 0);
  const waiting = (servers ?? []).reduce((n, s) => n + s.stats.counts.requests_pending, 0);
  const running = (servers ?? []).reduce((n, s) => n + s.running, 0);
  const title = [
    down ? `↓ ${formatSpeed(down)}` : null,
    waiting ? `${waiting} ✉` : null,
    running ? `${running} ⚙` : null,
  ]
    .filter(Boolean)
    .join("  ");
  const open = (name: string) => () => launchCommand({ name, type: LaunchType.UserInitiated });
  return (
    <MenuBarExtra isLoading={!servers} icon={Icon.HardDrive} title={title || undefined} tooltip="Lithium: your servers">
      {servers?.length === 0 && <MenuBarExtra.Item title="No server you run" />}
      {servers?.map((s) => (
        <MenuBarExtra.Section key={s.name} title={servers.length > 1 ? s.name : undefined}>
          <MenuBarExtra.Item
            title="Downloads"
            subtitle={`${s.stats.torrents.downloading} downloading${s.stats.torrents.download_per_second ? ` · ↓ ${formatSpeed(s.stats.torrents.download_per_second)}` : ""}`}
            icon={Icon.Download}
            onAction={open("downloads")}
          />
          <MenuBarExtra.Item
            title="Requests"
            subtitle={`${plural(s.stats.counts.requests_pending, "request")} waiting`}
            icon={Icon.Envelope}
            onAction={open("requests")}
          />
          <MenuBarExtra.Item title="Jobs" subtitle={`${s.running} running`} icon={Icon.Gear} onAction={open("jobs")} />
          <MenuBarExtra.Item
            title="Server Stats"
            subtitle={`CPU ${Math.round(s.stats.cpu.machine_percent)}% · ${s.stats.playing.sessions} playing`}
            icon={Icon.Gauge}
            onAction={open("stats")}
          />
        </MenuBarExtra.Section>
      ))}
    </MenuBarExtra>
  );
}
