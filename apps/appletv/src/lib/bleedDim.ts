import { effects } from '@lithium/tokens'

/** Whether a tile at `left` (on screen), `width` wide, is enough inside the page (`effects.visible`). */
export function shownEnough(left: number, width: number, pad: number, page: number) {
  'worklet'
  const shown = Math.min(left + width, page - pad) - Math.max(left, pad)
  return shown / width >= effects.visible
}
