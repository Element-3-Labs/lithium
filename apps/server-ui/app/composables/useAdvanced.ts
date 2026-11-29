import { useLocalStorage } from '@vueuse/core'

/** Per-browser "Advanced" toggle: reveals paths, ids and expert settings. */
export function useAdvanced() {
  return useLocalStorage('lithium-advanced', false)
}
