/**
 * The opacity a page fades to as a native stack transition starts for it (`closing`: it is leaving), or
 * `null` where the native fade already does it. The native 'fade' only fades the page on top (the pushed
 * one in, the popped one out); this fades the other, so both cross-fade.
 */
export function sceneFade(closing: boolean, focused: boolean, inStack: boolean): 0 | 1 | null {
  // Appearing: shown again under a page being popped, it fades back in (a pushed page is at 1 already).
  if (!closing) return 1
  // Covered by a pushed page (still in the stack, no longer focused); a popped or replaced page is the native fade's.
  return !focused && inStack ? 0 : null
}
