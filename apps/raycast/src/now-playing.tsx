import { Icon, launchCommand, LaunchType, MenuBarExtra, showHUD } from "@raycast/api";
import { type AppPlaying, type Command, playbackCommands } from "@lithium/core";
import { useEffect, useState } from "react";
import { ICONS } from "./catalog";
import { explain, loadCtx } from "./servers";

type Shown = { playing: AppPlaying | null; rows: Command[]; lists: Record<string, Command[]>; device?: string };

/** What plays in the app Raycast controls, with the player's controls, the queue and Move playback. */
export default function NowPlaying() {
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        const ctx = await loadCtx(true);
        const playing = (await ctx.app?.playing()) ?? null;
        const rows = playbackCommands(ctx, playing);
        // Lists (the queue, the devices) are read now: a menu can't load as it opens.
        const lists = Object.fromEntries(
          await Promise.all(
            rows.filter((r) => r.open).map(async (r) => [r.id, await r.open!("").catch(() => [])] as const),
          ),
        );
        setShown({ playing, rows, lists, device: ctx.open?.device });
      } catch {
        setShown({ playing: null, rows: [], lists: {} });
      }
    })();
  }, []);
  const run = (c: Command) => async () => {
    try {
      await showHUD(await c.run!());
    } catch (e) {
      await showHUD(explain(e));
    }
  };
  const playing = shown?.playing;
  const title = playing ? (playing.title.length > 24 ? `${playing.title.slice(0, 23)}…` : playing.title) : undefined;
  return (
    <MenuBarExtra
      isLoading={!shown}
      icon={playing && !playing.paused ? Icon.Play : Icon.Music}
      title={title}
      tooltip={playing ? `${playing.title}${playing.subtitle ? ` · ${playing.subtitle}` : ""}` : "Lithium"}
    >
      {playing ? (
        <MenuBarExtra.Section title={[playing.subtitle, shown?.device].filter(Boolean).join(" · ") || undefined}>
          {shown!.rows.map((c) =>
            c.open ? (
              <MenuBarExtra.Submenu key={c.id} title={c.label} icon={c.icon ? ICONS[c.icon] : undefined}>
                {(shown!.lists[c.id] ?? []).map((row) =>
                  row.open ? (
                    // A queued song: play it now.
                    <MenuBarExtra.Item
                      key={row.id}
                      title={row.label}
                      subtitle={row.group === "Now playing" ? "Now playing" : row.hint}
                      onAction={async () => {
                        const [jump] = await row.open!("");
                        if (jump) await run(jump)();
                      }}
                    />
                  ) : (
                    <MenuBarExtra.Item
                      key={row.id}
                      title={row.label}
                      subtitle={row.hint}
                      onAction={row.run ? run(row) : undefined}
                    />
                  ),
                )}
              </MenuBarExtra.Submenu>
            ) : (
              <MenuBarExtra.Item
                key={c.id}
                title={c.label}
                icon={c.icon ? ICONS[c.icon] : undefined}
                onAction={run(c)}
              />
            ),
          )}
        </MenuBarExtra.Section>
      ) : (
        <MenuBarExtra.Item title={shown ? "Nothing is playing" : "Loading…"} />
      )}
      <MenuBarExtra.Section>
        <MenuBarExtra.Item
          title="Control Lithium"
          icon={Icon.AppWindowGrid3x3}
          onAction={() => launchCommand({ name: "lithium", type: LaunchType.UserInitiated })}
        />
      </MenuBarExtra.Section>
    </MenuBarExtra>
  );
}
