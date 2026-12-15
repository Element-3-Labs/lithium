## 1. Model
- [ ] 1.1 Export EfficientAT `mn10_as` with its mel front end to ONNX; check tract's output against PyTorch's
- [ ] 1.2 Publish it as the `sonic-model-v1` release asset; set `MODEL_SHA256`

## 2. Server
- [x] 2.1 Migration `0103_sonic.sql`; `src/sonic.rs`: the job, the model download, the index
- [x] 2.2 `api/sonic.rs`: sounds-like and path; `RadioSource.sound` and `MixRules.sound`
- [x] 2.3 Tests in `tests/it/radio.rs` and `src/sonic.rs`; regenerate `@lithium/api-client`

## 3. Apps
- [x] 3.1 Core: `pathStart`, `SOUND_KINDS`, with tests
- [x] 3.2 Web: Radio by sound and Path here in the item menus; "Sounds like this" on artist and album pages
- [x] 3.3 Apple TV: the same
- [x] 3.4 e2e: `apps/web/tests/e2e/sonic.mjs`

## 4. Website
- [x] 4.1 A "Sonic analysis" entry in the catalog, and a section on the music media page
