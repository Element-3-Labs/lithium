import { Clapperboard, Home, Music, Search } from 'lucide-react'
import { type ComponentType, useRef } from 'react'
import { useLocation } from 'react-router'
import UserAvatar from '@/components/UserAvatar'
import { useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'
import { useServers } from '@/lib/servers'
import { useSession } from '@/lib/session'
import { cn } from '@/lib/utils'

export type Tab = 'home' | 'search' | 'music' | 'video' | 'you'

/** Which tab a page belongs to: its own path, or the hub it was opened from (a library by its kind). */
export function tabOf(pathname: string, musicLibrary: (path: string) => boolean): Tab | null {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`)
  if (pathname === '/') return 'home'
  if (under('/search')) return 'search'
  if (under('/music') || under('/playlists')) return 'music'
  if (under('/video') || under('/discover') || under('/calendar')) return 'video'
  if (under('/libraries')) return musicLibrary(pathname) ? 'music' : 'video'
  if (['/you', '/settings', '/offline', '/requests', '/server', '/profiles'].some(under)) return 'you'
  return null
}

const TABS: { tab: Exclude<Tab, 'you'>; to: string; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { tab: 'home', to: '/', label: 'Home', icon: Home },
  { tab: 'search', to: '/search', label: 'Search', icon: Search },
  { tab: 'music', to: '/music', label: 'Music', icon: Music },
  { tab: 'video', to: '/video', label: 'Video', icon: Clapperboard },
]

/** The phone's navigation: five tabs at the bottom, in thumb reach (phones only, never on TV). */
export default function TabBar() {
  const { pathname } = useLocation()
  const { libraries } = useLibraries()
  const { user: active } = useSession()
  const servers = useServers()
  const user = active ?? servers[0]?.user ?? null
  const music = libraries.filter((l) => l.kind === 'music').map((l) => `/libraries/${l.server}/${l.id}`)
  // A page of no tab (a title, a person) stays under the tab it was opened from, like a phone app's stack.
  const last = useRef<Tab | null>(null)
  const current = tabOf(pathname, (path) => music.some((p) => path === p || path.startsWith(`${p}/`))) ?? last.current
  last.current = current
  const tab = 'flex flex-1 flex-col items-center justify-center gap-1 rounded-lg text-[0.7rem] font-medium text-muted-foreground transition-colors'
  return (
    <nav
      aria-label="Main"
      data-bottom-bar
      // With Floating UI, inset with rounded corners like the player bars above it (styles.css adds the gap to --dock).
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] md:hidden floating:inset-x-3 floating:bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] floating:rounded-xl floating:border floating:pb-0 floating:shadow-lg"
    >
      <div className="flex h-[3.75rem] px-1">
        {TABS.map(({ tab: id, to, label, icon: Icon }) => (
          <Link key={id} to={to} aria-current={current === id ? 'page' : undefined} className={cn(tab, current === id && 'text-foreground')}>
            <Icon className={cn('size-6', current === id && 'text-primary')} />
            {label}
          </Link>
        ))}
        <Link to="/you" aria-current={current === 'you' ? 'page' : undefined} className={cn(tab, current === 'you' && 'text-foreground')}>
          {user ? (
            <UserAvatar name={user.display_name} seed={user.uid} url={user.avatar_url} size="xs" className={cn('size-6 text-[0.65rem]', current === 'you' && 'ring-2 ring-primary')} />
          ) : (
            <span className="size-6" />
          )}
          You
        </Link>
      </div>
    </nav>
  )
}
