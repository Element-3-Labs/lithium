# Spec Delta

## MODIFIED Requirements

### Requirement: Sidebar settings from the sidebar
The sidebar SHALL show, at the end of the logo's row, an icon button named "Customize the sidebar". The sidebar's settings (what shows, and in which order) SHALL always open in one dialog over the current page, without navigating: from that icon, from the person menu's "Customize the sidebar", from the link in Home's settings, and from the Sidebar card in Settings → Appearance. Closing the dialog SHALL put the focus back on what opened it.

#### Scenario: Opening it with the keys
- **WHEN** a person focuses the icon, presses Enter, then Escape
- **THEN** the dialog opens with the sidebar's entries, closes, and the focus is on the icon again, on the same page

#### Scenario: From the person menu or Appearance
- **WHEN** a person chooses "Customize the sidebar" in the person menu, or the Sidebar card in Settings → Appearance
- **THEN** the same dialog opens over the page they are on
