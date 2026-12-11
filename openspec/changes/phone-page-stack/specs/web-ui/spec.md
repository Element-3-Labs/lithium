## MODIFIED Requirements

### Requirement: Smooth page transitions
Page changes SHALL NOT cross-fade: the new page replaces the old one at once.

Opening a movie, show, season or episode from its poster SHALL move that poster into the detail page's poster, except in the phone layout. Going back SHALL move it into its tile when the tile is on the page.

The detail page SHALL appear with its content when the data arrives within about 400 ms, and with a skeleton otherwise.

In the phone layout, a page opened from another SHALL slide in from the right on top of it, and the page underneath SHALL stay alive while hidden. Back SHALL slide the top page out to the right and show the page underneath as it was left (scroll, loaded lists, state), without loading it again. At most 4 pages SHALL stay alive; a page further back loads again when reached. Opening a tab (Home, Search, Music, Video, You) or replacing the page SHALL start a new stack with that page. In the installed home-screen app, a drag from the left edge SHALL move the top page with the finger and go back when let go past a quarter of the width or flicked; otherwise it SHALL slide back.

With `prefers-reduced-motion` set, pages SHALL change without animation. Browsers without view transitions SHALL change pages without animation.

#### Scenario: Open a movie
- **WHEN** a user selects a movie poster in a library on a computer
- **THEN** the poster grows into the detail page's poster, and the rest of the page appears without a fade

#### Scenario: Back to an artist on a phone
- **WHEN** a person on a phone opens an artist from the music library, scrolls it, opens an album, then goes back
- **THEN** the album slides out to the right and the artist page shows at once at the same scroll, without loading again

#### Scenario: Swipe back in the home-screen app
- **WHEN** a person drags from the left edge of a page past a quarter of the screen and lets go
- **THEN** the page follows the finger, slides out, and the previous page shows as it was left

#### Scenario: Reduced motion
- **WHEN** the user's system asks for reduced motion
- **THEN** pages change without animation
