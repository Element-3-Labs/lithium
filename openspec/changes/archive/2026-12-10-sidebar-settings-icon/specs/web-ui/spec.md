# Spec Delta

## ADDED Requirements

### Requirement: Sidebar settings from the sidebar
The sidebar SHALL show, at the end of the logo's row, an icon button named "Customize the sidebar". It SHALL open the sidebar's settings (what shows, and in which order) in a dialog over the current page, without navigating. Closing the dialog SHALL put the focus back on the icon.

#### Scenario: Opening it with the keys
- **WHEN** a person focuses the icon, presses Enter, then Escape
- **THEN** the dialog opens with the sidebar's entries, closes, and the focus is on the icon again, on the same page
