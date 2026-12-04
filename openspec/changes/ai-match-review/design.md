# Design

## Decisions
- **Storage:** `items.ai_confidence` (migration 0060): set when `ask_ai` gives the match, cleared when a normal search or a person sets the match. Validation reuses `match_checked`.
- **The confidence:** the model answers `confidence` (0–100) in its JSON. It's stored as is: the search's score drops whenever two results are close (The Matrix and The Matrix Reloaded), so mixing it in would bury most AI matches. The search's notes show next to it instead.
- **API:**
  - `GET /matches/ai/review?library&limit&offset` lists the AI matches not checked yet, by confidence descending, with `total` and every listed confidence (to count what a threshold covers).
  - `POST /matches/ai/validate {at_least, library?}` marks them checked and saves each fix next to its media in the background, like Confirm.
  - Single rows use `POST /items/{id}/metadata/confirm` and the Fix match dialog.
- **UI:** an "AI matches" entry under the server's Settings, after Matches.
