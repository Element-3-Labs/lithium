## 1. Server
- [x] 1.1 `Engine::leftovers` and `Engine::delete_leftovers`
- [x] 1.2 `import::leftovers` (in a library or not) and the periodic deletion of those in a library
- [x] 1.3 `GET/DELETE /downloads/leftovers`
- [x] 1.4 Server tests: a removed download's identical copy is deleted on its own; an unknown file is listed and deleted only when asked; a listed download's file and `..` are refused
- [x] 1.5 Regenerate the API client

## 2. Web
- [x] 2.1 Downloads page: the notice, the review dialog (all checked), the deletion and its toast

## 3. Website and tests
- [x] 3.1 Website: the docs and the "clean downloads folder" catalog text
- [x] 3.2 e2e `apps/web/tests/e2e/grab.mjs`: the notice, the dialog, unchecking one, deleting the others
