## 1. Server
- [ ] 1.1 Migration: `wanted.ended`; TVmaze show status parsed; saved on add and refresh
- [ ] 1.2 `monitor::finish_if_done`: movie/album available, or show ended with every monitored episode available; deletes and publishes `wanted.changed`
- [ ] 1.3 Called after each import and in the daily refresh
- [ ] 1.4 Tests: movie at cutoff leaves; below cutoff stays; running show stays; ended complete show leaves; files and downloads kept

## 2. Web
- [ ] 2.1 Downloads row: an imported download without a wanted entry reads "Added to <folder>"
- [ ] 2.2 Unit test of that row; e2e downloads script in Chrome
