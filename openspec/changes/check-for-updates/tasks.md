## 1. Desktop app

- [x] 1.1 `check_update` command; the page checks on open and hourly instead of a one-time event at launch
- [x] 1.2 Tray "Check for Updates…" (emits `check-updates`)
- [x] 1.3 Settings › Devices "Updates" card: version, check, answer
- [x] 1.4 e2e `apps/web/tests/e2e/desktop-updates.mjs`

## 2. Server app

- [x] 2.1 Hourly checks; `check_update` command that wakes the install-when-idle loop
- [x] 2.2 Tray "Check for Updates…" when no update waits
- [x] 2.3 Settings row: version, check, answer (and the window preview's stand-ins)
