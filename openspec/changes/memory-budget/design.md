# Design

## Context

An iPhone XR (3 GB) running the TestFlight app: iOS killed the web view's page process at 1.5 GB (JetsamEvent, `com.apple.WebKit.WebContent`, `highwater`; the GPU process held 300 MB more).

## How it was measured

- WebKit (Playwright's, macOS) and Safari in the iOS simulator, at iPhone XR size (414 × 896, 2×), and Chrome; the page process's `phys_footprint` (what iOS counts) read with `footprint`, every round of a walk.
- Walks: Home's tiles two levels deep and back, the Music and Video tabs, a library scrolled; and a library of 2,000 films with their own posters, scrolled 60 screens, then 12 films opened from where the grid is and closed.
- A walker injected into a test build (no automation attached) for Safari and the simulator's iPhone app.

## Findings

Ruled out, each by measurement:

- JavaScript or DOM leaks: in Chrome, after 8 rounds the heap stays at 14 MB and the page at about 680 nodes (forced garbage collection).
- View transitions, Web Animations, blur and backdrop filters: turning each off changed nothing once the machine was quiet (an earlier gap came from other walkers changing Home's rows meanwhile).
- Image blobs (artwork from a token server, in every app): encoded, 10 to 100 KB each, at most 400: a few tens of MB.

The cost: every poster scrolled past stayed on the page, decoded (about 1.4 MB a poster at a phone's 2×), and pages kept in the phone's page stack kept theirs.

| 2,000 films, WebKit at iPhone size | main | this change |
|---|---|---|
| Posters holding a picture after 60 screens | 482 | 28 |
| Their decoded pixels | 405 MB | 20 MB |
| Page process, opening films from deep in the grid | 592–620 MB | 237–263 MB |
| Page process, back in the grid | 291 MB | 254 MB |

Scrolling a whole large library on `main` decodes every poster: 2,000 posters are about 2.8 GB, past what a phone or a TV allows.

## Decisions

- **In `ServerImg`, for every image**: one watch about two screens around the window (and past the edges of rows that scroll sideways). Near: the picture; far: a placeholder of the box the picture had. A tile keeps its place, title, link and focus target, so the D-pad, Find and dragging keep working. Coming back near, the picture comes from the browser's cache (or the blob cache), with no new download.
- **No virtual list**: rows built stay built (`useProgressive`), as before; only the pictures go. A virtual list would also drop what the D-pad and Find need.
- **The page stack stays** (instant Back with everything as it was): its hidden pages are far from the screen, so their pictures go too, and come back as the page slides in.

## Risks

- A picture coming back near may show a frame or two after its tile, when scrolling very fast: two screens ahead leaves time to decode it.
