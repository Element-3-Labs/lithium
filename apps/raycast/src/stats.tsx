import { LIVE_MS, openAll } from "@lithium/core";
import { CatalogList } from "./catalog";
import { loadCtx } from "./servers";

/** Server Stats of every server you run (it needs a token with the “Run the server” level). */
export default function Command() {
  return (
    <CatalogList
      title="Server Stats"
      live={LIVE_MS}
      empty={{ title: "No server you run", description: "Shown for servers where you're an admin." }}
      load={async () => openAll(await loadCtx(), "stats")}
    />
  );
}
