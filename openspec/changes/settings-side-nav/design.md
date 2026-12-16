## Decisions
- **Everything open, no folding.** The person chose it: fewer key presses, and every page is visible.
- **The list is one target from outside.** Its rows are many and the page's controls rarely level with the
  right one, so Left from the page goes to the current page's row whatever its height, and Up and Down in
  the page never enter the list (`data-nav-pages` in `spatialNav`).
- **Focus stays in the list after OK**, through a `sideNav` state on the link: settings pages each render
  their own layout, so the list is mounted again. Pages opened any other way start on their content.
- **The list is as tall as fits under the title**, and scrolls by itself. Taller, its last rows would be
  under the window's edge until the page scrolls.
- **Grids use container queries**: the content is about 220 px narrower than the window suggests.
