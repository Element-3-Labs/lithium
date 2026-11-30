## ADDED Requirements

### Requirement: Smooth page transitions
Page changes SHALL cross-fade.

Opening a movie, show, season or episode from its poster SHALL move that poster into the detail page's poster. Going back SHALL move it into its tile when the tile is on the page.

The detail page SHALL appear with its content when the data arrives within about 400 ms, and with a skeleton otherwise.

With `prefers-reduced-motion` set, pages SHALL change without animation. Browsers without view transitions SHALL change pages without animation.

#### Scenario: Open a movie
- **WHEN** a user selects a movie poster in a library
- **THEN** the poster grows into the detail page's poster, while the rest of the page fades in with its content

#### Scenario: Reduced motion
- **WHEN** the user's system asks for reduced motion
- **THEN** the detail page appears without animation
