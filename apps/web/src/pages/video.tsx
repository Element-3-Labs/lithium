import { CalendarDays, ChevronRight, Compass } from 'lucide-react'
import HubLibraries, { hubRow, useHubLibraries } from '@/components/hub/HubLibraries'
import { useTitle } from '@/lib/head'
import { useLibraries } from '@/lib/libraries'
import { Link } from '@/lib/nav'

const MORE = [
  { to: '/discover', label: 'Discover', text: 'What’s popular and what’s coming', icon: Compass },
  { to: '/calendar', label: 'Calendar', text: 'New episodes and releases', icon: CalendarDays },
]

/** The phone's Video tab: the movie, show and other video libraries, then Discover and Calendar. */
export default function Page() {
  useTitle('Video · Lithium')
  const { loaded } = useLibraries()
  const libraries = useHubLibraries(['movies', 'shows', 'other'])
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-semibold tracking-tight">Video</h1>
      <HubLibraries libraries={libraries} />
      {!libraries.length && loaded && <p className="text-muted-foreground">No movie or show library yet.</p>}
      <ul className="flex flex-col gap-1" aria-label="More">
        {MORE.map(({ to, label, text, icon: Icon }) => (
          <li key={to}>
            <Link to={to} className={hubRow} data-arrival={(!libraries.length && to === '/discover') || undefined}>
              <span className="grid size-10 flex-none place-items-center rounded-md bg-surface-raised text-muted-foreground">
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{label}</span>
                <span className="block truncate text-sm text-muted-foreground">{text}</span>
              </span>
              <ChevronRight className="size-5 flex-none text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
