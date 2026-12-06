import { openAll } from "@lithium/core";
import { CatalogList } from "./catalog";
import { loadCtx } from "./servers";

/** Requests of every server you run (it needs a token with the “Run the server” level). */
export default function Command() {
  return (
    <CatalogList
      title="Requests"
      empty={{ title: "No request waiting", description: "Shown for servers where you're an admin." }}
      load={async () => openAll(await loadCtx(), "requests")}
    />
  );
}
