## 1. App

- [x] 1.1 `AppNav.tsx`: "About {version}" (Info icon, `/about`) first, then "Servers you manage", Switch profile last; the phone You hub ends with About and Switch profile
- [x] 1.2 `vite.config.ts` and `env.d.ts`: `__APP_COMMIT__` (GITHUB_SHA, else git, else "unknown") and `__APP_BUILT__`
- [x] 1.3 `pages/about.tsx`: the app's build, each signed-in server's version, links to what's new, source and license

## 2. Checks

- [x] 2.1 e2e `apps/web/tests/e2e/about.mjs`: menu order, About opens by keyboard, shows the version, commit and the server's version
- [x] 2.2 Rerun the e2e scripts that walk the profile menu (feedback, hubs-profiles, offline)
- [x] 2.3 `pnpm typecheck && pnpm test`
