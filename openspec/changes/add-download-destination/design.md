## Decisions

### The download remembers its library
- `wanted` is unique per title (`kind, provider, provider_id`), across libraries.
- Rather than moving the entry, a download keeps its own `library_id`.
- At import, `run()` uses the download's library when it is set, else the entry's. Everything downstream (destination, templates, rescan, matching) follows from that.

### Manual downloads reuse Wanted
- An import needs a title (`Wanted`) for names, episode titles and matching. A hand-added download is linked to the existing entry, or to a new one with `monitor = 'none'`, which `monitor.rs` never searches for.
- `wanted.rs::add` is split into `create_entry()`, used by both the Wanted API and downloads.
- **Alternative considered:** a separate "manual title" table. Rejected: it would duplicate episode lists, titles and matching.

### Identify
- `release::parse(name)` gives the title, year, season and episodes. A season or episode marker means a show.
- The search is the same as discover: `search_titles()` is shared by the TMDB and TVmaze lookups.
- **Ranking:** an exact normalized title first, then the same year, then the provider's order.
- Each result notes when the title is already wanted, and in which library.

### Destination changes
- `PUT /downloads/{id}/destination` is refused with `409` once the download is imported: its files are already in a library.
- Setting a destination clears `import_error`. If the download has finished, the import job starts.
- `null` clears `wanted_id` and `library_id`. An existing Wanted entry is never deleted.

## Risks / Trade-offs

- **"Don't monitor" entries appear on the Wanted page.** That's intended: they show what was downloaded and imported. The owner can switch one to monitored later.
