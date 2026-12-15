## 1. Server
- [x] 1.1 `local_ai.rs`: catalog (pinned), llama-server download (pinned, unpacked with tar), router start, load, stop, leftovers stopped
- [x] 1.2 Kind `local` in `ai.rs`, loaded before asking; migration `0103_local_models.sql`
- [x] 1.3 `GET/POST /models/local`, `DELETE /models/local/downloads/{file}`; delete removes the file; `local` refused in `/models`
- [x] 1.4 Tests: unit (addresses, split files, pins, checked downloads), `tests/it/local_models.rs`

## 2. Web, site, image
- [x] 2.1 Run on this server card; ModelsEditor shows local models (name and sharing only), Remove asks first
- [x] 2.2 E2e `tests/e2e/local-models.mjs` (stand-in Hugging Face and llama-server in `run.mjs`)
- [x] 2.3 Website: catalog, agents page, docs (configuration, matches)
- [x] 2.4 Docker image on Debian 13 with libssl3t64 and libgomp1
