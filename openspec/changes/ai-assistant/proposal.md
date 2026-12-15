## Why

People want to ask Lithium in their own words, "a horror movie for tonight", "calm jazz for dinner", and get an answer they can act on, not a search page. Lithium already has AI models (for matching) and an MCP tool set for outside agents, but nothing inside the apps that talks back, and only admins can connect a model.

## What Changes

- **The assistant**: `POST /assistant` runs the person's model with tools (search, titles, genres, smart filters, home rows, playlists, radio, titles to request, the household's tastes, episodes watched; for admins server problems and match candidates), with the caller's token, so their permissions apply. It answers with words, rows of titles (only titles the person may see) and buttons (play, shuffle, queue, radio, save as playlist, request, follow, rematch, open). The model never acts: buttons run in the app, when pressed. At most 8 tool steps and 2 minutes.
- **Models for everyone, and people's own**: tool calling in the Anthropic and OpenAI formats; a model's test also checks it can call tools. Admins mark models "Everyone can use it" and set the assistant on or off and its default model (`/assistant/settings`). Each person picks their model (`/me/assistant`) and may add their own (`/me/models`), used only for them; a non-admin's model may not point at the server's network.
- **Previously on…**: `POST /assistant/recap` recaps a show up to the person's next episode, without spoilers, cached per person, episode and language.
- **Translated subtitles**: `POST /playback/{session}/subtitles/{name}/translate` translates the playing track cue by cue, timings kept, stored like a downloaded subtitle.
- **Apps**: a floating button bottom right (above the music bar) with a ring that turns while it thinks; a side panel with the conversation, tiles and buttons; typed on devices with a keyboard, spoken elsewhere; ⌘I / Ctrl+I; voice commands without a clear match go to the assistant; "Previously on…" on show pages and the episode player; "Translate to …" in the player's subtitles; Settings → AI assistant (the button switch, synced; the model; your models). Apple TV: the same, dictated; your own models are added from another device (QR code).

## Capabilities

### New Capabilities
- `assistant`: the assistant, its models and choices, recaps.

### Modified Capabilities
- `subtitles`: translation by the assistant's model.

## Impact

Server: migration 0101, `ai.rs` (tool calling), `api/models.rs` (owners, everyone), `api/assistant.rs`, `subtitles/translate.rs`, `api/subtitles.rs`, `mcp.rs`, `auth.rs`, `sync.rs`. Core: `assistant.ts`, settings sections. Web: assistant button and panel, voice fallback, palette, shortcuts, settings pages, models editor, player. Apple TV: the same. Website: catalog, agents, movies, shows and music pages.
