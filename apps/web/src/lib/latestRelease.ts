/** Lithium's published releases, newest first: GitHub's API answers browsers on any origin. */
const RELEASES = 'https://api.github.com/repos/Element-3-Labs/lithium/releases?per_page=20'

type Release = { tag_name: string; draft: boolean; prerelease: boolean }

/** `1.2.3` as numbers; null for anything else (FFmpeg's `ffmpeg-9.1-2`, a `-beta`). */
function parts(version: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)
  return m ? m.slice(1).map(Number) : null
}

/** Whether `a` is a later version than `b`; false when either isn't `x.y.z`. */
export function isNewer(a: string, b: string): boolean {
  const x = parts(a)
  const y = parts(b)
  if (!x || !y) return false
  const i = x.findIndex((n, k) => n !== y[k])
  return i >= 0 && x[i]! > y[i]!
}

/** The newest published Lithium version (`0.6.0`), or null when none is published. Throws when GitHub can't be reached. */
export async function latestVersion(): Promise<string | null> {
  const res = await fetch(RELEASES, { headers: { accept: 'application/vnd.github+json' } })
  if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? 'too many checks, try again later' : `GitHub answered ${res.status}`)
  const releases = (await res.json()) as Release[]
  let best: string | null = null
  for (const r of releases) {
    if (r.draft || r.prerelease || !parts(r.tag_name)) continue
    const version = r.tag_name.replace(/^v/, '')
    if (!best || isNewer(version, best)) best = version
  }
  return best
}
