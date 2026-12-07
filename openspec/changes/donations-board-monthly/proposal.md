## Why
Donors should be able to give every month, not only once. And supporters should be thanked on the site itself, in order of what they've given, without anyone's amount being shown.

## What Changes
- The donate form gets "How often": One time (default) or Monthly. Monthly sends `frequency=recurring` to the GitHub Sponsors checkout; it works without JavaScript too.
- A supporters board comes back on the donate page. `GET /api/board` reads the Element-3-Labs sponsors from GitHub's GraphQL API (an owner's token, `GITHUB_SPONSORS_TOKEN`), ranks public sponsors by lifetime total and returns only names, logins, avatars and profile links. Private sponsors are only counted. `HIDDEN_SPONSORS` takes logins off the board. The answer is cached an hour.
- The privacy policy says what the board shows.
- Supersedes the "Supporters on GitHub" requirement of `donations-github-sponsors`.

## Impact
- `apps/site`: donate page, home page copy, `functions/api/board.ts`, `functions/lib/board.ts`, `functions/lib/github.ts`, `functions/lib/env.ts`, privacy policy, README, tests.
- Before deploying: create the token and set the Pages secret `GITHUB_SPONSORS_TOKEN`; without it, the board says it isn't available.
