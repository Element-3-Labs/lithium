## Context

See proposal.md. The web's `MediaPlayer` seeks at once on every skip; the Apple TV player (`play/[file].tsx`) gathers the remote's clicks into a pending target applied 800 ms after the last one. Both keep doing so; only the tally of what the bubble shows is shared.

## Decisions

- **`skipTally(prev, seconds, from, duration, now)` in core.** Returns `{ total, target, until }`. A skip within `until` continues from `prev.target` (the pending target on Apple TV, the just-sought position on the web); the same direction adds to `total`, the other direction starts a new total. `until = now + SCRUB_SETTLE_MS`. Pure and unit-tested; each app owns its timer.
- **Quiet seeks.** A skip reveals the controls only if they already show (to restart their hiding delay); the web's `seek` and the Apple TV's `seek` take a `quiet` flag for that.
- **Holding Down** uses `useTVEventHandler` `longDown` (key down) in `MusicPlayer`, which is always mounted, and `requestTVFocus` on a module ref held by the bar's Play/Pause. Dialogs are native modals, which keep the focus engine inside them, so they need no check.
- **Focus across songs.** The bar is remounted per song (its player is keyed by the entry). The bar's Play/Pause remembers, as it unmounts, whether it had focus; the next one asks for focus on mount if so.
- **Scrubber pan.** `TVEventControl.enableTVPanGesture()` only while adjusting (it would otherwise compete with focus swipes), disabled on finish. Translation maps across the scrubber's width to the duration, from the value at the pan's start; swipe events are ignored while a pan is under way.
- **Web OK with hidden controls**: `playerAction('Enter')` returns `toggle` in TV mode with the controls hidden when focus is on the player or a (hidden) control, so Skip and Up next keep their own OK.
- **Queue sheet focus** follows through `requestTVFocus` on the row's button after the queue re-renders (refs by entry key).

## Risks / Trade-offs

- [The pan scale may feel fast or slow on a real Siri Remote] → it maps the full scrubber width to the full duration, as the handle's own scale; can be tuned without spec change.
- [D-pad focus moves can't be driven in the simulator here] → checked by code reading; screenshots for what shows.
