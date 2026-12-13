## Why
With a remote, the full-screen music player is several presses away: Down to the bar, then to its title, then OK. Holding Down already jumps to the bar; holding Up should open the full player just as directly.

## What Changes
- Holding Up for half a second, while a song plays in the bar, opens the full-screen player from anywhere outside a dialog. A short Up still moves focus as before.
- While a song's bar is shown, Up's key repeats before the hold no longer scroll the page, as Down's already don't.
- The Apple TV app gets the same gesture separately (it has its own remote handling, owned by another change).

## Impact
- `apps/web/src/lib/spatialNav.ts`, `apps/web/tests/spatialNav.test.ts`, `apps/web/tests/e2e/now-playing.mjs`.
- Every app built on the web UI: desktop, Android TV, Fire TV, Tizen, webOS, Xbox, the browser.
