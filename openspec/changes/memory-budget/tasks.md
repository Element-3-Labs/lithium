## 1. Artwork

- [x] 1.1 `ServerImg` lets go of its picture beyond about three screens (a placeholder of the same box), and gets it back when near; unit test in `tests/lazyImage.test.tsx`
- [x] 1.2 Re-measure in WebKit at iPhone size (the 2,000-film walk); record before and after in `design.md`

## 2. Tests

- [x] 2.1 e2e `apps/web/tests/e2e/memory.mjs` (Chrome): a library of about 80 films with posters; scrolled to the end, the pictures on the page stay bounded; scrolled back, the first posters show again
- [x] 2.2 `pnpm typecheck && pnpm test`, and the e2e scripts that cover images and the page stack: memory, phone-page-stack, library, home
