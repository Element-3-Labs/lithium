// The root CHANGELOG.md, split into releases for the website's Changelog page.

export type Release = { version: string; date: string; body: string }

/** Numeric parts of a version, for ordering ("0.10.0" after "0.9.1"). */
const parts = (v: string) => v.split(/[.-]/).map((p) => Number.parseInt(p, 10) || 0)

/** Whether version `a` comes after `b`. */
export function newer(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** Its `## <version> — <YYYY-MM-DD>` sections, in file order (newest first), without those after `upTo` (not released yet). */
export function releases(text: string, upTo?: string): Release[] {
  return text
    .split(/^## /m)
    .slice(1)
    .map((section) => {
      const [heading = '', ...rest] = section.split('\n')
      const m = heading.match(/^(\d+\.\d+\.\d+\S*)\s+[—-]\s+(\d{4}-\d{2}-\d{2})\s*$/)
      if (!m) throw new Error(`CHANGELOG.md: a release heading must read "## <version> — <YYYY-MM-DD>", not "## ${heading}"`)
      return { version: m[1]!, date: m[2]!, body: rest.join('\n').trim() }
    })
    .filter((r) => !upTo || !newer(r.version, upTo))
}
