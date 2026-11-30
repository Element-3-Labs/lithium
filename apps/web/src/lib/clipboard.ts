/**
 * Copies `text`. The clipboard API needs a secure context, which a LAN address over plain HTTP
 * isn't; then the text is selected in `fallback` so the person can press Ctrl/Cmd+C.
 */
export async function copyText(text: string, fallback?: HTMLInputElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    fallback?.focus()
    fallback?.select()
    return false
  }
}
