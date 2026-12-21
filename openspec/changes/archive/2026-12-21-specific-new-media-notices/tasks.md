# Tasks

## 1. Server

- [x] 1.1 `notify/mod.rs`: `NewTitle` gets `name`, `of` and `codes`; `Listing::words` words from specific to generic.
- [x] 1.2 `notify/sources.rs`: new titles carry their artist or show, and the one episode a new show or season came with; new episodes carry their numbers and are remembered in `announced_titles`, so one found again isn't told again.
- [x] 1.3 `tests/it/notifications.rs`: `a_new_episode_is_told_once_by_its_number`; the wording in the others.

## 2. Website

- [x] 2.1 `apps/site/src/content/docs/notifications.md`: what a notification says.

## 3. e2e

- [x] 3.1 `apps/web/tests/e2e/new-titles.mjs`: the new wording, and a new show come with one episode told as that episode.
