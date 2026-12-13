import type { Schemas } from '@lithium/api-client'
import { formatBytes, formatDuration } from './format'
import { languageName } from './playback'
import { versionLabel } from './player'
import { audioDetails, audioFormat } from './tracks'

// The "Media info" an item's menu opens, the same in every app (web components/MediaInfoDialog,
// the Apple TV's): what the item is, then each of its files and their streams.

/** A titled group of label/value rows. */
export type InfoSection = { title: string; rows: [string, string][] }

/** A file of the item, with what the server found inside it (null while unknown). */
export type InfoFile = { file: Schemas['MediaFile']; info: Schemas['MediaInfo'] | null }

/** The external ids' sources, as they write themselves. */
const PROVIDERS: Record<string, string> = { tmdb: 'TMDB', imdb: 'IMDb', thetvdb: 'TheTVDB', tvdb: 'TheTVDB', musicbrainz: 'MusicBrainz' }

const keep = (rows: [string, string | null | undefined | false][]) => rows.filter((row): row is [string, string] => !!row[1])

/** "18.4 Mb/s", or "320 kbps" under a megabit (a song's). */
const rate = (bits: number | null | undefined) => (!bits || bits <= 0 ? null : bits < 1_000_000 ? `${Math.round(bits / 1000)} kbps` : `${(bits / 1_000_000).toFixed(1)} Mb/s`)

/** "HEVC · 3840×2160 · Main 10 · 10-bit · 23.976 fps · HDR10" (unknowns left out). */
export function videoLine(v: Schemas['VideoStream']): string {
  return [
    v.codec.toUpperCase(),
    v.width && v.height ? `${v.width}×${v.height}` : null,
    v.profile,
    v.bit_depth ? `${v.bit_depth}-bit` : null,
    v.frame_rate ? `${Number(v.frame_rate.toFixed(3))} fps` : null,
    v.hdr,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** "English · AC3 · Main · 48 kHz · 5.1 · Commentary · default" (unknowns left out). */
export function audioLine(a: Schemas['AudioStream']): string {
  return [languageName(a.language), audioFormat(a.codec), a.profile, audioDetails(null, a.sample_rate, a.channels), a.title, a.default && 'default'].filter(Boolean).join(' · ')
}

/** "French · SUBRIP · forced" (unknowns left out). */
export function subtitleLine(s: Schemas['SubtitleStream']): string {
  return [languageName(s.language) ?? 'Unknown language', s.codec.toUpperCase(), s.title, s.forced && 'forced', s.default && 'default'].filter(Boolean).join(' · ')
}

/** The sections of an item's media info: the item, then one per file (numbered when there are several). */
export function mediaInfoSections(item: Schemas['ItemDetail'], files: InfoFile[]): InfoSection[] {
  const about: InfoSection = {
    title: 'About',
    rows: keep([
      ['Kind', item.kind[0]!.toUpperCase() + item.kind.slice(1)],
      ['Year', item.year ? String(item.year) : null],
      ['Length', item.runtime ? `${item.runtime} min` : item.duration ? formatDuration(item.duration) : null],
      ['Genres', item.genres.join(', ')],
      ['Studio', item.studios.join(', ')],
      ['Country', item.country],
      ['Rating', item.content_rating],
      // A song's file details, as the server read them while scanning (a video's are under File).
      ['Audio', item.kind === 'track' && item.audio_codec ? [audioFormat(item.audio_codec), audioDetails(item.bitrate, item.sample_rate, item.audio_channels)].filter(Boolean).join(' · ') : null],
      ['Added', item.added_at.slice(0, 10)],
      ['Metadata', item.metadata_status],
      ...Object.entries(item.external_ids).map(([provider, id]): [string, string] => [PROVIDERS[provider] ?? provider, String(id)]),
    ]),
  }
  const sections = files.map(({ file, info }, i): InfoSection => ({
    title: files.length > 1 ? `File ${i + 1}` : 'File',
    rows: keep([
      ['Name', file.file_name],
      // A linked server's copy: its details stay on that server, so what the link knows.
      ['Server', file.server ? `${file.server}${file.reachable ? '' : ' (not reachable now)'}` : null],
      ['Quality', file.server && !info ? versionLabel({ width: file.width, height: file.height, hdr: file.hdr ? 'HDR' : null }, undefined) : null],
      ['Size', formatBytes(file.size)],
      ['Container', info?.container.toUpperCase()],
      ['Length', info?.duration ? formatDuration(info.duration) : null],
      ['Bitrate', rate(info?.bitrate)],
      ...(info?.video ?? []).map((v, n, all): [string, string] => [all.length > 1 ? `Video ${n + 1}` : 'Video', videoLine(v)]),
      ...(info?.audio ?? []).map((a, n, all): [string, string] => [all.length > 1 ? `Audio ${n + 1}` : 'Audio', audioLine(a)]),
      ...(info?.subtitles ?? []).map((s, n, all): [string, string] => [all.length > 1 ? `Subtitles ${n + 1}` : 'Subtitles', subtitleLine(s)]),
    ]),
  }))
  return [about, ...sections]
}
