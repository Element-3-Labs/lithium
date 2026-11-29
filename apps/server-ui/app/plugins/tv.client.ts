import { installSpatialNav } from '~/composables/spatialNav'

/** TV support: `?tv=1` turns on the 10-foot scale for the session; arrow keys move focus everywhere. */
export default defineNuxtPlugin(() => {
  const params = new URLSearchParams(location.search)
  if (params.has('tv')) sessionStorage.setItem('lithium-tv', params.get('tv') === '0' ? '0' : '1')
  if (sessionStorage.getItem('lithium-tv') === '1') document.documentElement.classList.add('tv')
  installSpatialNav()
  // Escape goes back on TV remotes, unless a dialog handles it.
  addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role="dialog"]')) history.back()
  })
})
