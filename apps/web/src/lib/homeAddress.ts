import { findHome, healthKey } from '@lithium/core'
import { lanAddress } from './castDevices'
import { isLocalAddress, localNetwork } from './localNetwork'
import { patchServer, servers } from './servers'

/** Servers being checked now: one check at a time each. */
const checking = new Set<string>()

/** Moves server `key` to its home address when it answers there, or back to the given one (`findHome`). */
async function check(key: string) {
  const entry = servers.get().find((s) => s.key === key)
  // The page's own server stays where the page came from; a server not signed in can't say.
  if (!entry || entry.url === '' || !entry.token || entry.disabled || checking.has(key)) return
  checking.add(key)
  try {
    // Android 17: a home address isn't tried until the app may use the local network (it isn't asked for here).
    const keyAt = (base: string) => (isLocalAddress(base) && localNetwork.get() !== 'granted' ? Promise.resolve(null) : healthKey(base))
    const change = await findHome(entry, () => lanAddress(key), keyAt)
    if (change) patchServer(key, change)
  } finally {
    checking.delete(key)
  }
}

const checkAll = () => servers.get().forEach((s) => void check(s.key))

/** Checks every server now, then each time the app comes back to the front or the network changes. */
export function installHome() {
  checkAll()
  // A server added or signed in to later is checked once its token is there.
  const seen = new Set(servers.get().filter((s) => s.token).map((s) => s.key))
  servers.subscribe(() => {
    for (const s of servers.get()) {
      if (s.token && !seen.has(s.key)) {
        seen.add(s.key)
        void check(s.key)
      }
    }
  })
  addEventListener('online', checkAll)
  localNetwork.subscribe(() => localNetwork.get() === 'granted' && checkAll())
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkAll())
  ;(navigator as Navigator & { connection?: EventTarget }).connection?.addEventListener('change', checkAll)
}
