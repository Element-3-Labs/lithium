let can: boolean | undefined
/** Whether this device draws 3D (WebGL 2), asked once. */
export function canDraw3d(): boolean {
  if (can === undefined) {
    const gl = document.createElement('canvas').getContext('webgl2')
    can = !!gl
    // Few can be open at once: this one isn't needed any more.
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return can
}
/** It said it could, and it failed: not again until the page reloads. */
export const no3d = () => void (can = false)
