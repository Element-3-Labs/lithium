# Tasks

## 1. Sliders with a D-pad
- [x] 1.1 `spatialNav.ts`: pure `rangeKey(key, adjusting)`, a capture-phase listener with a `data-adjusting` mode (pointerdown starts it, focusout ends it), no more range exception for arrows. Verify with `rangeKey` unit tests in `tests/logic.test.ts`.
- [x] 1.2 Adjusting style in `styles.css` and the accessible hint on the Scrubber and volume inputs. Verify by eye and `pnpm typecheck`.
- [x] 1.3 e2e: the music bar's seek bar (Right reaches Queue; Enter then Right seeks; Escape stops without closing) and the video player with `?tv=1`. Verify with `BROWSERS=chrome` runs of the touched scripts.
- [x] 1.4 With a keyboard (not `html.tv`) a focused slider takes Left/Right at once and Up/Down move on; the OK hint is TV-only; e2e checks keyboard seeking on the music bar and the video player. Verify with `rangeKey(key, adjusting, false)` unit tests and the Chrome e2e.
