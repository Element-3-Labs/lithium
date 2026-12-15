## 1. Server
- [x] 1.1 Migration `0100_wanted_ended.sql`: `wanted.ended`, `imported_files.title_key`; TVmaze show status parsed; saved on add and refresh
- [x] 1.2 `monitor::finish_if_done`: movie/album available, or show ended with every monitored episode available; deletes and publishes `wanted.changed`
- [x] 1.3 Called after each import and at each RSS pass; upgrades find older imports by title as well
- [x] 1.4 Tests: movie at cutoff leaves; below cutoff stays; running show stays; ended complete show leaves; files and downloads kept

## 2. Web
- [x] 2.1 Downloads row: an imported download without a wanted entry reads "Added to <folder>"
- [x] 2.2 E2e `download-plan.mjs` in Chrome (the imported row reads "Added to Films"); website point updated
