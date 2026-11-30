## 1. Server

- [ ] 1.1 Migration `0025_private_indexers.sql`; API fields (`username`, `password`, `cookie`, `seed_ratio`, `seed_minutes`; `password_set`, `cookie_set`) with validation
- [ ] 1.2 `IndexerAuth`: Basic auth and cookie on searches and tests; `resolve_link` sends them only to the indexer's host (integration test with a mock that checks the headers)
- [ ] 1.3 Challenge solver: detection, FlareSolverr v1 client, 30-minute clearance cache, one retry; `indexer_solver_url` setting (unit test for detection; integration test with a mock solver and a mock challenged indexer)
- [ ] 1.4 Seeding rules per indexer in the engine tick (unit test of the rule)
- [ ] 1.5 Regenerate the API client

## 2. UI

- [ ] 2.1 Indexer dialog: Advanced "Private tracker" fields (credentials, seeding rules) and the note about Prowlarr and Jackett
- [ ] 2.2 Settings → Indexers: challenge solver URL
