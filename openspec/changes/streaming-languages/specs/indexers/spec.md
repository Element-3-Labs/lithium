## ADDED Requirements

### Requirement: Indexer languages
An indexer MAY name the language of its releases whose name gives none, and MAY name the only languages kept from it. A release with subtitle tags (VOSTFR) SHALL never take the indexer's language. MULTi releases SHALL always be kept. When a search wants languages and the indexer keeps none of them, the indexer SHALL NOT be searched.

#### Scenario: A French tracker's untagged release
- **WHEN** an indexer's language for untagged releases is French and it lists `Heat.1995.1080p.BluRay.x264-A`
- **THEN** the release counts as French

#### Scenario: Only French kept
- **WHEN** an indexer keeps only French and lists a German release and a MULTi one
- **THEN** only the MULTi release is kept from it

## MODIFIED Requirements

### Requirement: Release name parsing
Release titles SHALL be parsed into:
- title, year, season and episodes;
- resolution, source, video codec, HDR format, audio;
- languages, subtitle languages (VOSTFR, SUBFRENCH), release group, and proper or repack.

Short language tags (FR, GER, ENG, JAP, SPA) SHALL count only after the title.

#### Scenario: Movie release
- **WHEN** the title is `The.Matrix.1999.2160p.UHD.BluRay.REMUX.HDR.DV.HEVC.TrueHD.7.1.Atmos-GROUP`
- **THEN** it parses as The Matrix (1999), 2160p, Remux, HEVC, Dolby Vision + HDR10, TrueHD Atmos, group GROUP

#### Scenario: Subtitled release
- **WHEN** the title is `Shogun.S01E01.VOSTFR.1080p.WEB.x264-GROUP`
- **THEN** it has no audio language and French subtitles
