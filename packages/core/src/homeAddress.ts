/** A server's entry, as far as its home address goes (web and Apple TV `ServerEntry`). */
export type HomeEntry = {
  key: string
  /** The address in use. */
  url: string
  /** The address the person gave, while `url` is the home address. */
  address?: string
  /** The server's home-network address, last learned (tried even when the given address doesn't answer). */
  home?: string
}

/**
 * Where to reach server `entry` from now, as a change to its entry (null: none). `ask` gives the
 * server's home address through the address in use; `keyAt` the key of the server answering at an
 * address. Either may fail or give null (away from home, a server down).
 */
export async function findHome(
  entry: HomeEntry,
  ask: () => Promise<string | null>,
  keyAt: (base: string) => Promise<string | null>,
): Promise<Partial<HomeEntry> | null> {
  const given = entry.address ?? entry.url
  // A server on this very device is best reached where it is.
  if (/^https?:\/\/(localhost|127\.|\[::1\])/.test(given)) return null
  const answers = async (home: string | null | undefined): Promise<boolean> =>
    !!home && home !== given && (await keyAt(home).catch(() => null)) === entry.key
  const at = (home: string) => (entry.url === home && entry.home === home ? null : { url: home, address: given, home })
  // Asked and the learned address tried at once: the given address may not answer from home (a
  // router that drops traffic to its own public address), so the question waits 3 s at most.
  const [asked, known] = await Promise.all([within(3000, ask().catch(() => null)), answers(entry.home)])
  // Reached at its home address already (or a server on a LAN address): nothing to switch.
  if (asked === given) return null
  if (asked && asked !== entry.home && (await answers(asked))) return at(asked)
  if (known) return at(entry.home!)
  const learned = asked && asked !== entry.home ? { home: asked } : null
  return entry.address ? { url: given, address: undefined, ...learned } : learned
}

/** `promise`'s value, or null after `ms`. */
const within = <T>(ms: number, promise: Promise<T>) =>
  Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))])

/** The key of the Lithium server answering `/health` at `base` within 2 s, or null. */
export async function healthKey(base: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), 2000)
  try {
    const response = await fetcher(`${base}/api/v1/health`, { signal: abort.signal, credentials: 'omit' })
    const body = (await response.json()) as { public_key?: unknown }
    return response.ok && typeof body.public_key === 'string' ? body.public_key : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
