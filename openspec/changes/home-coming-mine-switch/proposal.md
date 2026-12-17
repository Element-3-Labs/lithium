## Why
Home's "Coming this week" row only ever listed the person's libraries, with no way to see everything coming out from Home, and the day a title comes out hid at the start of its small caption.

## What Changes
- An "Only my libraries" toggle in the row's header, on by default (the row as before); off, the row lists everything coming out this week, most popular first, like the Calendar. Remembered on the device with the row's kinds. Kids profiles keep their libraries and don't see the toggle, as on the Calendar.
- The row shows whenever the week has releases, so the toggle stays reachable when nothing of the libraries comes ("Nothing from your libraries this week.").
- Each tile carries a day pill on its artwork: Today, Tomorrow, then the short weekday. The caption goes back to its own text.

## Impact
- `packages/core`: `comingMine` Home setting, `dayBadge()`.
- Web (and every web-UI shell) and Apple TV Home, `DiscoverTile` on both.
- e2e: `apps/web/tests/e2e/home.mjs`. Website: discover feature page and catalog.
