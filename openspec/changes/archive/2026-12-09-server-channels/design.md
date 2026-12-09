# Design

## Storage
A table of its own, `server_channels`, rather than a nullable `user_id` on `notification_channels`: server channels have no session, no per-person overrides, but a list of notification keys and of libraries. `kinds` is a JSON array of keys; `libraries` a JSON array of ids, NULL for every library (the API shows NULL as `[]`). The secret is sealed with `share::secrets`, as for people.

## Routing
`Audience` gains `Server` (server channels only). `route()` first sends any notice whose audience isn't `Users(..)` to every enabled server channel that carries its key and whose libraries allow it: the notice's `library`, or its `item`'s library; a notice about no library (downloads, problems, updates) passes the library filter. `Users(..)` notices never reach a server channel, so nothing personal is published.

Personal notices get a public twin with `Audience::Server`, sent once:
- `episode.new`: per show with new episodes (or one summary above `EPISODES_ONE_BY_ONE`), whoever follows it;
- `request.available`: "Now available · Title", once per title even when several people asked.

`library.new` (Everyone) and the admins' notices (Admins) reach server channels as they are: one post each, whatever the number of people.

## Delivery
`channels::deliver` takes a `ChannelRow`; a server channel builds one (no user, no session, no overrides). `deliver_twice` and `keep_outcome` take a `Table` (people or server) to keep the outcome on the right row.

## Catalog
`Kind.server` says which notifications a server channel may carry; a new channel gets those that aren't admin-only. `GET /server/channels` serves that list with the channels, so the UI has no list of its own.

## Web
The add dialog and the kind fields move from `pages/settings/notifications.tsx` to `components/settings/ChannelDialog.tsx`; both pages pass their endpoints. A server channel's card lists its notifications as switches (for everyone, for admins) and a libraries choice ("Every library", or a switch per library), all D-pad reachable.
