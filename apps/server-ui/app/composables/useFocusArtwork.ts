import type { Schemas } from '@lithium/api-client'

type Item = Schemas['Item']

/**
 * Plex Apple TV / Plexamp behaviour: the focused or hovered item tints the page and shows its backdrop.
 * Returns the item to show behind the grid and a handler for tiles.
 */
export function useFocusArtwork() {
  const featured = ref<Item | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  function feature(item: Item | null) {
    clearTimeout(timer)
    // A short delay keeps fast D-pad or mouse sweeps from flickering the theme.
    timer = setTimeout(() => (featured.value = item), item ? 120 : 400)
  }
  useArtworkTheme(() => featured.value?.colors)
  onBeforeUnmount(() => clearTimeout(timer))
  return { featured, feature }
}
