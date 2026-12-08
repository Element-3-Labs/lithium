/** Why a station can't play: an http stream on an https page (the browser blocks it), else a stream that fails. */
export function stationProblem(url: string | null | undefined, page = location.protocol) {
  return page === 'https:' && url?.startsWith('http:') ? 'This station only streams over http, which this page can’t play.' : 'This station can’t play right now.'
}

/** Genres typed as "jazz, smooth jazz". */
export const splitGenres = (text: string) =>
  text
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean)
