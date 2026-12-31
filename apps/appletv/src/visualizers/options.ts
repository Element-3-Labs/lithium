import { storage } from '@/lib/storage'
import { createStore } from '@/lib/store'
import type { Option } from './sdk'

type Kept = Pick<Option, 'key' | 'on'>
const all = new Map<string, ReturnType<typeof read>>()
function read({ key, on }: Kept) {
  const { get, use, set } = createStore(on)
  void storage.get(key).then((was) => was && set(was === 'on'), () => {})
  return {
    get,
    use,
    set: (next: boolean) => {
      set(next)
      void storage.set(key, next ? 'on' : 'off').catch(() => {})
    },
  }
}

/** A visualizer's switch, kept on this TV. Read from there the first time it's asked for. */
export function optionOf(option: Kept) {
  if (!all.has(option.key)) all.set(option.key, read(option))
  return all.get(option.key)!
}
