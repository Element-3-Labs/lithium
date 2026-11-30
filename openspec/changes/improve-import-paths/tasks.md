## 1. Server

- [x] 1.1 Render templates part by part (`/` gives folders), drop empty folder parts, and validate templates (unit tests)
- [x] 1.2 Import destination: a template with folders is placed under the item's library folder (reusing folders that differ only in case) and skips the season-folder reuse; the scanner reads `02 - Title` inside season folders (integration test)
- [x] 1.3 `update_settings` validates every field before saving; add `POST /settings/downloads/preview`; regenerate the API client

## 2. UI

- [x] 2.1 `FolderPicker` takes an optional starting folder; "Browse…" for the downloads folder
- [x] 2.2 Live template preview with the error under the field; document `/` in the hints
