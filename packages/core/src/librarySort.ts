/** How a library page is ordered and filtered; kept in the address and remembered per library. */
export type Sort = 'title' | 'added' | 'year' | 'rating' | 'rotten_tomatoes' | 'played'
export type Order = 'asc' | 'desc'
export type LibraryView = { sort: Sort; order: Order; unwatched: boolean; fresh: boolean; genre: string }
/** Where the "Rating" sort takes its score: the best one, or one source. */
export type RatingSource = 'best' | 'tmdb' | 'imdb' | 'rotten_tomatoes' | 'metacritic'

/** The scores a library's "Rating" sort can order by (Settings → Appearance → Ratings). */
export const RATING_SOURCES: { value: RatingSource; label: string }[] = [
  { value: 'best', label: 'Best score' },
  { value: 'tmdb', label: 'TMDB' },
  { value: 'imdb', label: 'IMDb' },
  { value: 'rotten_tomatoes', label: 'Rotten Tomatoes' },
  { value: 'metacritic', label: 'Metacritic' },
]

/** A stored source, or `best` for anything else. */
export const parseRatingSource = (stored: string | null): RatingSource => RATING_SOURCES.find((s) => s.value === stored)?.value ?? 'best'

export const SORTS: { value: Sort; label: string }[] = [
  { value: 'title', label: 'Title' },
  { value: 'added', label: 'Date added' },
  { value: 'year', label: 'Release year' },
  { value: 'rating', label: 'Rating' },
  { value: 'rotten_tomatoes', label: 'Rotten Tomatoes' },
  { value: 'played', label: 'Recently watched' },
]

/** The order each sort starts in: A–Z, the others newest or best first. */
export const naturalOrder = (sort: Sort): Order => (sort === 'title' ? 'asc' : 'desc')

export const DEFAULT_VIEW: LibraryView = { sort: 'title', order: 'asc', unwatched: false, fresh: false, genre: '' }

const isSort = (value: unknown): value is Sort => SORTS.some((s) => s.value === value)

/** The view from the address, else the one saved for this library, else the default; bad values are ignored. */
export function parseView(params: { has: (key: string) => boolean; get: (key: string) => string | null }, saved?: Partial<LibraryView> | null): LibraryView {
  const fromUrl = ['sort', 'order', 'unwatched', 'fresh', 'genre'].some((key) => params.has(key))
  const source = fromUrl
    ? { sort: params.get('sort'), order: params.get('order'), unwatched: params.get('unwatched') === '1', fresh: params.get('fresh') === '1', genre: params.get('genre') ?? '' }
    : (saved ?? {})
  const sort = isSort(source.sort) ? source.sort : DEFAULT_VIEW.sort
  const order = source.order === 'asc' || source.order === 'desc' ? source.order : naturalOrder(sort)
  return { sort, order, unwatched: source.unwatched === true, fresh: source.fresh === true, genre: typeof source.genre === 'string' ? source.genre : '' }
}

/** The address parameters for a view; the default view has none. */
export function viewParams(view: LibraryView): Record<string, string> {
  const params: Record<string, string> = {}
  if (view.sort !== DEFAULT_VIEW.sort) params.sort = view.sort
  if (view.order !== naturalOrder(view.sort)) params.order = view.order
  if (view.unwatched) params.unwatched = '1'
  if (view.fresh) params.fresh = '1'
  if (view.genre) params.genre = view.genre
  return params
}

/** The API query for a view. */
export function viewQuery(
  view: LibraryView,
  source: RatingSource = 'best',
): { sort: Sort; order: Order; unwatched?: boolean; fresh?: boolean; genre?: string; rating_source?: Exclude<RatingSource, 'best'> } {
  return {
    sort: view.sort,
    order: view.order,
    unwatched: view.unwatched || undefined,
    fresh: view.fresh || undefined,
    genre: view.genre || undefined,
    // The "Rating" sort by one source, as chosen in Appearance.
    rating_source: view.sort === 'rating' && source !== 'best' ? source : undefined,
  }
}
