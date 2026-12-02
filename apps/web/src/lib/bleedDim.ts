/**
 * Full-width rows (`.bleed`) run into the side margins, beside the sidebar and to the window edge.
 * Their tiles that aren't wholly inside the page are dimmed (`data-outside`, styled in styles.css).
 */
export function installBleedDim(root: Document = document) {
  const watched = new WeakSet<Element>()
  const watch = (row: HTMLElement) => {
    if (watched.has(row)) return
    watched.add(row)
    // The page's edge inside the row is its own padding (the `--pad` it bleeds by).
    const inset = parseFloat(getComputedStyle(row).paddingLeft) || 0
    const seen = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.target.toggleAttribute('data-outside', e.intersectionRatio < 0.98)),
      { root: row, rootMargin: `0px -${inset}px`, threshold: [0, 0.98, 1] },
    )
    const observeChildren = () => [...row.children].forEach((child) => seen.observe(child))
    observeChildren()
    new MutationObserver(observeChildren).observe(row, { childList: true })
  }
  const scan = () => root.querySelectorAll<HTMLElement>('.bleed').forEach(watch)
  scan()
  new MutationObserver(scan).observe(root.body, { childList: true, subtree: true })
}
