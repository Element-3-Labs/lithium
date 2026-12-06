import { findCommands, libraryCommands } from "@lithium/core";
import { CatalogList } from "./catalog";
import { loadCtx } from "./servers";

/** Titles on every server, to play, queue or open; before typing, what you were watching. */
export default function Search() {
  return (
    <CatalogList
      title="Search Lithium"
      placeholder="Search titles, artists and albums"
      searches
      empty={{
        title: "Nothing found",
        description: "Not here? Titles you can request, or add to wanted, show when nothing matches.",
      }}
      load={async (query) => {
        const ctx = await loadCtx();
        if (query.trim().length >= 2) return findCommands(ctx, query);
        const [continuing] = libraryCommands(ctx);
        return continuing!.open!("");
      }}
    />
  );
}
