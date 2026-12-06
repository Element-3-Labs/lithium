## Why
Streaming libraries pick releases by language only through a release-rules profile. Untagged releases count as English, so a French tracker's untagged French releases are rejected, and VOSTFR releases look untagged. One kept release per title is shared by everyone, so a household with several languages can't each see and play their own.

## What Changes
- **Indexers** get a language for their untagged releases, and the languages kept from them. An indexer keeping none of the wanted languages isn't searched.
- **Release names**: VOSTFR and other subtitle tags are read as the original audio with subtitles. Short tags (FR, GER, ENG, JAP, SPA) are read after the title.
- **Streaming libraries** offer languages. Each check records which of them a title is available in.
- **Each person** picks among a library's languages, by default the ones they speak. Lists show only titles available in their languages. Play picks a release in their languages, their own language first.

## Capabilities
### New Capabilities
- `streaming-libraries`: languages offered, each person's choice, availability by language.
### Modified Capabilities
- `indexers`: languages per indexer, and subtitle and short language tags in release names.

## Impact
- Server: migration 0071; `acquire/release.rs`, `decide.rs` and `availability.rs`; `api/indexers.rs`, `libraries.rs` and `stream_items.rs`; `library/mod.rs`; `api/items.rs`.
- API: new indexer and library fields, and `GET`/`PUT /libraries/{id}/languages`.
- Web: the indexer form, the library dialog, and language toggles on a streaming library's page.
