import { casting } from '@/lib/cast'
import { queue } from '@/lib/queue'
import { controlling } from '@/lib/remote'

/**
 * Where something floating at the bottom of the window sits: above the tab bar, and above the
 * player bar (music, casting, or another device's) while one shows. A Tailwind `bottom-*` class.
 */
export function useAboveBars(): string {
  // Every store read on every render (a short-circuit would skip hooks and break React's hook order).
  const music = queue.use()
  const cast = casting.use()
  const held = controlling.use()
  return music || cast || held
    ? 'bottom-[calc(var(--dock)+var(--dock-pad)+5.5rem)] floating:bottom-[calc(var(--dock)+var(--dock-pad)+7rem)]'
    : 'bottom-[calc(var(--dock)+var(--dock-pad)+1rem)]'
}
