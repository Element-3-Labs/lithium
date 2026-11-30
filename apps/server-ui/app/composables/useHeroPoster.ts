/**
 * The poster that moves between a tile and its detail page during a page transition.
 * View transitions need each name on one element only, and an item can show on several
 * shelves, so one tile at most "owns" the name: the one clicked, or on the way back the
 * first one showing that item. With no owner, the detail page's poster carries it.
 */
interface Hero {
  id: number | null
  /** The tile holding the name; null means the detail page. */
  owner: number | null
}

let tiles = 0

const useHero = () => useState<Hero>('hero-poster', () => ({ id: null, owner: null }))
/** True while the router handles a back or forward button press (set by the hero plugin). */
export const useHistoryNavigation = () => useState('history-navigation', () => false)

/** For a tile showing item `id`: whether it carries the name, and `claim()` to call on click. */
export function useHeroTile(id: () => number) {
  const hero = useHero()
  const me = ++tiles
  if (useHistoryNavigation().value && hero.value.id === id() && hero.value.owner === null) hero.value.owner = me
  return {
    named: computed(() => hero.value.id === id() && hero.value.owner === me),
    claim: () => (hero.value = { id: id(), owner: me }),
  }
}

/** For a detail page showing item `id`: whether its poster carries the name. */
export function useHeroDetail(id: number) {
  const hero = useHero()
  if (hero.value.id === id) hero.value.owner = null
  // Coming back to this page from another item keeps that item's name for its tile here.
  else if (!useHistoryNavigation().value) hero.value = { id, owner: null }
  return computed(() => hero.value.id === id && hero.value.owner === null)
}
