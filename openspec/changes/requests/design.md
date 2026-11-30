## Decisions
- **Storage:** a request stores its own title, year, artist and poster, fetched from the provider when it is made. Lists then need no provider calls, and a refused request still reads well.
- **One open request per person and title,** enforced by a partial unique index on pending requests.
- **Accepted at once:**
  - for admins and *Auto accept* people, using the first library of the kind with its profile, monitoring everything;
  - when the title is already on the wanted list, since nobody needs to decide;
  - without a fitting library, the request waits, so an admin can add a library first.
- **Already here:** asking for a title already in a library the person can see answers `409`. A title hidden from them (another library, or over their age limit) can still be asked for; the admin decides.
- **The state is derived,** not stored: `pending`, `refused`, `accepted`, then `downloading` while a linked download is not imported, then `available` once an item with the provider id exists.
- **Events:** `request.changed` carries only the id, because the event bus broadcasts to every client. Clients refetch what they may see.
- **Now available:** the caller's accepted requests whose item they can see and haven't dismissed (`seen_at`). Opening the title, or "Dismiss", sets `seen_at`.

## Out of scope
- notifications outside the app;
- quotas;
- age checks at request time;
- single tracks and discographies.
