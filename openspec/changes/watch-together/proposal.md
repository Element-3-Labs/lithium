## Why
Friends in different homes want to watch the same film at the same moment, each on their own screen: pause for one pauses for all, and nobody gets ahead. Plex had Watch Together (removed in 2025) and Jellyfin has SyncPlay. Lithium has none.

## What Changes
- Anyone who can play a film, an episode or a video starts a group from its "⋯" → Watch together. The group gets a 6-character code and the title starts playing.
- Others join by typing the code ("Join a group watching together", in the person's menu and the command palette), or from an invite. Whoever starts or joins can invite people of their server from the player's group button. The invite reaches their open apps, which offer to join.
- In the group, play, pause and seek reach everyone. A player that falls more than 2 seconds behind jumps to the group's position. A member who buffers holds the others until ready, for 30 seconds at most. The player's group button shows who is in, the code, the invite list and Leave.
- Friends on linked servers can join a group too. Their server forwards their calls over the link and relays the group's changes to them. A group on a linked server's title lives on that server.
- Groups live in the server's memory. Up to 20 people can join a group. A group ends when its last member leaves, or after 6 hours with no activity.
- Apple TV: start a group from a title's menu, join by code from the person's menu, and answer an invite. The player follows the group, and its group button shows the code, the members, the invite list and Leave.

## Impact
- Server:
  - `src/together.rs` (new): the groups.
  - `api/together.rs` (new): the routes, forwarding over links, and the relay.
  - `AppState.together`.
  - Events `together`, `together.ended` and `together.invite`.
- Web:
  - `lib/together.ts`;
  - `components/TogetherButton.tsx` and `components/TogetherHost.tsx`;
  - the player (`MediaPlayer.tsx`), the title page, the person's menu and the palette.
- Core: `together.ts` (`followGroup`, `togetherMembers`, `togetherCode`).
- Apple TV:
  - `lib/together.ts` and `components/Together.tsx`;
  - the player, its controls, the title page and the sidebar menu.
- Not covered:
  - Music.
  - Titles from streaming libraries.
  - Cast sessions.
  - Inviting people of a linked server. They join with the code.
