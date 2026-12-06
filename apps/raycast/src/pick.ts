/** What picking an app needs to know of it. */
export type Pickable = {
  id: number;
  device: string;
  mine: boolean;
  report: { platform?: string | null; playing?: { paused: boolean } | null } | null;
};

/** A device name compared loosely: “Olivier’s MacBook Pro” and “olivier-s-macbook-pro.local” are the same Mac. */
const loose = (name: string) =>
  name
    .toLowerCase()
    .replace(/\.local$/, "")
    .replace(/[^a-z0-9]/g, "");

/**
 * The app Raycast controls: the one chosen while it's open, else the one playing, else this Mac's
 * desktop app, else a desktop app, else the first. The person's own apps come before anyone else's
 * (an admin's token sees everyone's).
 */
export function pickApp<T extends Pickable>(apps: T[], chosen: number | undefined, host: string): T | undefined {
  const mine = apps.some((a) => a.mine) ? apps.filter((a) => a.mine) : apps;
  const desktop = (a: T) => a.report?.platform === "desktop";
  return (
    apps.find((a) => a.id === chosen) ??
    mine.find((a) => a.report?.playing && !a.report.playing.paused) ??
    mine.find((a) => desktop(a) && loose(a.device) === loose(host)) ??
    mine.find(desktop) ??
    mine[0]
  );
}
