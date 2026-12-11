## 1. No fade
- [x] 1.1 `styles.css`: no root cross-fade; the poster move stays
- [x] 1.2 `lib/nav.tsx`: no view transition in the phone layout

## 2. Phone page stack
- [x] 2.1 `lib/pageStack.ts`: the stack's steps (push, back, replace, tab root, cap of 4), unit-tested in `tests/pageStack.test.ts`
- [x] 2.2 `components/PageStack.tsx`: kept pages in `<Activity>`, each with its own location; slide in and out; scroll kept
- [x] 2.3 `router.tsx`: the stack in the phone layout
- [x] 2.4 Swipe from the left edge in the home-screen app

## 3. Checks
- [x] 3.1 e2e `apps/web/tests/e2e/phone-page-stack.mjs`
- [x] 3.2 Existing phone e2e scripts pass; `pnpm typecheck && pnpm test`
