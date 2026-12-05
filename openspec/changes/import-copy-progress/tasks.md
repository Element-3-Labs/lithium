## 1. Server
- [ ] 1.1 `importing` progress map in `AppState`; cleared when an import ends
- [ ] 1.2 `Shares::copy_in` takes a progress callback; its local branch copies in chunks
- [ ] 1.3 `link_or_copy` fallback copies in chunks and reports progress
- [ ] 1.4 Import publishes `download.progress` at most once a second while copying
- [ ] 1.5 `import_copied` / `import_size` on `GET /api/v1/downloads`; API client regenerated
- [ ] 1.6 Tests: `copy_in` reports increasing progress ending at the size; the list shows the fields during a copy and not after

## 2. Web
- [ ] 2.1 Downloads row: "Adding to <folder> · X of Y" and the bar fills with the copy
- [ ] 2.2 Unit test of the row text; e2e downloads script in Chrome
