## 1. Server
- [x] 1.1 `Download.indexer_name` filled from the indexers table in `TorrentEngine::list`
- [x] 1.2 Server test: a download grabbed from an indexer lists its name; one added by hand has none
- [x] 1.3 Regenerate the API client

## 2. Web
- [x] 2.1 Downloads page: "From <indexer>" in the details line; the filter matches it

## 3. Website and tests
- [x] 3.1 Website: the downloads feature page and its catalog entry name the indexer
- [x] 3.2 e2e `apps/web/tests/e2e/grab.mjs`: a download grabbed from an indexer shows "From <indexer>"
