/** What the files chosen for "Import media" are: which make one title, and what their names say. */

const VIDEO = ['mkv', 'mp4', 'm4v', 'avi', 'mov', 'webm', 'ts', 'm2ts', 'wmv', 'mpg', 'mpeg']
const AUDIO = ['mp3', 'flac', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'alac', 'wma']
const SUBTITLES = ['srt', 'ass', 'ssa', 'sub', 'vtt']
const COVER = /^(cover|folder|front)\.(jpe?g|png)$/i

const split = (name: string): [string, string] => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? [name.slice(0, dot), name.slice(dot + 1).toLowerCase()] : [name, '']
}
export const stem = (name: string) => split(name)[0]
const extension = (name: string) => split(name)[1]

/** Whether `name` is media for a library of `kind`. */
export const isMedia = (kind: string, name: string) => (kind === 'music' ? AUDIO : VIDEO).includes(extension(name))
/** Whether `name` comes along with a library's media: subtitles, or lyrics and covers. */
const goesAlong = (kind: string, name: string) => (kind === 'music' ? extension(name) === 'lrc' || COVER.test(name) : SUBTITLES.includes(extension(name)))
/** Whether a file dropped on the app can be imported in some library. */
export const isImportable = (name: string) => VIDEO.includes(extension(name)) || AUDIO.includes(extension(name))

/** What the file picker offers for a library of `kind`. */
export const accept = (kind: string) => (kind === 'music' ? [...AUDIO, 'lrc', 'jpg', 'jpeg', 'png'] : [...VIDEO, ...SUBTITLES]).map((e) => `.${e}`).join(',')

/**
 * The files of each title: a movie or a video is one file with the subtitles named after it; a
 * show's episodes and an album's tracks go together. `skipped`: what the library can't take.
 */
export function groupFiles<F extends { name: string }>(kind: string, files: F[]): { groups: F[][]; skipped: F[] } {
  const byName = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const media = byName.filter((f) => isMedia(kind, f.name))
  const along = byName.filter((f) => !isMedia(kind, f.name) && goesAlong(kind, f.name))
  const others = byName.filter((f) => !media.includes(f) && !along.includes(f))
  if (!media.length) return { groups: [], skipped: byName }
  if (kind === 'shows' || kind === 'music') return { groups: [[...media, ...along]], skipped: others }
  const taken = new Set<F>()
  const groups = media.map((video) => {
    const own = along.filter((f) => {
      const rest = f.name.slice(stem(video.name).length)
      return !taken.has(f) && (media.length === 1 || (f.name.toLowerCase().startsWith(stem(video.name).toLowerCase()) && !/^[\p{L}\p{N}]/u.test(rest)))
    })
    own.forEach((f) => taken.add(f))
    return [video, ...own]
  })
  return { groups, skipped: [...others, ...along.filter((f) => !taken.has(f))] }
}

/** Where a file name stops being a title: a year, an episode, or what a release says of itself. */
const TAG = /\b((19|20)\d{2}|s\d{1,2} ?e\d+|\d{1,2}x\d{2,3}|\d{3,4}p|[48]k|uhd|blu ?ray|bdrip|web ?dl|web ?rip|hdtv|dvdrip|x26[45]|h ?26[45]|hevc|av1|remux)\b/i

/** The title and year a file name says: "The.Lost.Valley.2019.1080p.mkv" is "The Lost Valley", 2019. */
export function guessTitle(name: string): { title: string; year: string } {
  const text = stem(name).replace(/[._]+/g, ' ').trim()
  // Not at the start: "1917" and "2001 A Space Odyssey" are titles.
  const at = text.slice(1).search(TAG)
  const title = (at < 0 ? text : text.slice(0, at + 1)).replace(/[\s([{-]+$/, '').trim()
  const year = at < 0 ? '' : (text.slice(at + 1).match(/\b(?:19|20)\d{2}\b/)?.[0] ?? '')
  return { title: title || text, year }
}

/** The season and episode a file name says; else the first season, and its place among the files. */
export function guessEpisode(name: string, position: number): { season: string; episode: string; title: string } {
  const text = stem(name).replace(/[._]+/g, ' ')
  const found = text.match(/\bs(\d{1,2}) ?e(\d{1,4})\b/i) ?? text.match(/\b(\d{1,2})x(\d{2,3})\b/)
  if (!found) return { season: '1', episode: String(position + 1), title: '' }
  const rest = text.slice(found.index! + found[0].length).replace(/^[\s-]+/, '')
  const at = rest.search(TAG)
  return { season: String(Number(found[1])), episode: String(Number(found[2])), title: (at < 0 ? rest : rest.slice(0, at)).replace(/[\s([{-]+$/, '').trim() }
}

/** A track's number and title from its file name: "03 - Dusk.flac" is "Dusk", 3. */
export function guessTrack(name: string, position: number): { track: string; title: string } {
  const text = stem(name).replace(/_+/g, ' ').trim()
  const found = text.match(/^(\d{1,3})(?:\s*[-.]\s*|\s+)(.+)$/)
  return found ? { track: String(Number(found[1])), title: found[2]! } : { track: String(position + 1), title: text }
}
