let can: boolean | undefined
/** Whether this device draws "Waves", asked once: WebGL 2, on a graphics card (its processor alone is far too slow). */
export function canDrawWaves(): boolean {
  if (can === undefined) {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true })
    can = !!gl
    // Few can be open at once: this one isn't needed any more.
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return can
}
/** It said it could, and it failed: not again until the page reloads. */
export const noWaves = () => void (can = false)
