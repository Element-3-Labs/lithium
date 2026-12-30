import { isTv } from './tv'

let can: boolean | undefined
/** Whether this device draws "Night drive", asked once: WebGL 2, on a graphics card (its processor alone is far too slow), and into pictures of full light, which only a TV's plainer scene does without. */
export function canDraw3d(): boolean {
  if (can === undefined) {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true })
    can = !!gl && (isTv() || !!gl.getExtension('EXT_color_buffer_float'))
    // Few can be open at once: this one isn't needed any more.
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return can
}
/** It said it could, and it failed: not again until the page reloads. */
export const no3d = () => void (can = false)
