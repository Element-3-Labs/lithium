import { mergeRecent, unwrap } from '@lithium/core'
import { requireOptionalNativeModule } from 'expo'
import { useEffect } from 'react'
import { AppState } from 'react-native'
import { useServers } from './session'
import { SHELF_QUERY, SHELF_SIZE, shelfItems, type ShelfItem } from './topShelf'

/** modules/top-shelf; missing in a build without it (Expo Go). */
const native = requireOptionalNativeModule<{ save(items: ShelfItem[]): Promise<void> }>('TopShelf')

/**
 * Keeps the Top Shelf (what tvOS shows above Lithium's icon) on the newest movies and shows of the
 * servers in use: at launch, when they change, and when the app goes to the background, where the
 * person sees it next.
 * shortcut: refreshed only while the app runs; titles added while it's closed show from its next
 * launch. A background refresh would need the extension to call the servers itself (a shared keychain).
 */
export function useTopShelf() {
  const { inUse, apiFor } = useServers()
  const signedIn = inUse.map((s) => `${s.key}:${s.token}`).join(' ')
  useEffect(() => {
    if (!native) return
    const save = async () => {
      const homes = await Promise.all(
        inUse.map((s) =>
          unwrap(apiFor(s.key).GET('/api/v1/home', { params: { query: { sections: 'recent', limit: SHELF_SIZE * 2, recent_kinds: SHELF_QUERY } } })).then(
            (home) => [{ server: s.key, home }],
            () => [],
          ),
        ),
      )
      // Every server down: the shelf keeps what it had rather than going empty.
      if (inUse.length && !homes.flat().length) return
      await native.save(shelfItems(mergeRecent(homes.flat(), SHELF_SIZE * 2), inUse))
    }
    const run = () => void save().catch(() => {})
    run()
    const sub = AppState.addEventListener('change', (state) => state === 'background' && run())
    return () => sub.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `signedIn` stands for the servers in use
  }, [signedIn])
}
