/**
 * A map kept in the tab's sessionStorage under `name`, so it survives a reload. Only the `cap` most
 * recently set entries stay. A stored value that doesn't parse, or fails `valid`, is left out.
 */
export function sessionMap<V>(name: string, valid: (value: unknown) => value is V, cap = 50) {
  let map: Map<string, V>
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(name) ?? '[]')
    const entries = Array.isArray(stored) ? stored.filter((e): e is [string, V] => Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && valid(e[1])) : []
    map = new Map(entries.slice(-cap))
  } catch {
    map = new Map()
  }
  return {
    get: (key: string) => map.get(key),
    set(key: string, value: V) {
      map.delete(key)
      map.set(key, value)
      for (const old of map.keys()) {
        if (map.size <= cap) break
        map.delete(old)
      }
      try {
        sessionStorage.setItem(name, JSON.stringify([...map]))
      } catch {
        // Storage full or blocked: the map still works while the app is open.
      }
    },
  }
}
