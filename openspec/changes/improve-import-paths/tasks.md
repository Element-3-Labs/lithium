## 1. Server

- [ ] 1.1 Render templates part by part (`/` gives folders), drop empty folder parts, and validate templates (unit tests)
- [ ] 1.2 Import destination: a template with folders is placed under the item's library folder and skips the season-folder reuse (integration test)
- [ ] 1.3 `update_settings` validates every field before saving; add `POST /settings/downloads/preview`; regenerate the API client

## 2. UI

- [ ] 2.1 `FolderPicker` takes an optional starting folder; "Browse…" for the downloads folder
- [ ] 2.2 Live template preview with the error under the field; document `/` in the hints
