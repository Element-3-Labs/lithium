# Spec Delta

## ADDED Requirements

### Requirement: Fixing matches one after another
The Fix match dialog SHALL open with focus in its title field and the provider's results for the item's title. Results SHALL follow the title and year as they are typed; ↓ and ↑ SHALL move between results and Enter SHALL choose the highlighted one (the first after each search). Choosing a doubtful title's current entry SHALL confirm the match. The dialog SHALL show the item's file, library and why it is listed. On the Matches page, "Fix one by one" and a row's "Fix…" SHALL walk through the listed titles from there: after a choice, or a skip (Shift+Enter or Skip), the next title SHALL open with focus in its field, showing its position in the list; Escape SHALL end the walk, and after the last title it SHALL close on the list, where skipped titles remain.

#### Scenario: Two titles from the keyboard
- **WHEN** an admin starts "Fix one by one", presses ↓ then Enter on the first title, then Shift+Enter on the second
- **THEN** the first is matched and off the list, the second stays listed, and the walk ends
