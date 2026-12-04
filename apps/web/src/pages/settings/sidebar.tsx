import { ArrowDown, ArrowUp, GripVertical, Home, ListMusic } from 'lucide-react'
import { type ComponentType, Fragment, useRef } from 'react'
import SettingsLayout from '@/components/SettingsLayout'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { GAP_CLASS, useDragReorder } from '@/hooks/useDragReorder'
import { useTitle } from '@/lib/head'
import { useLibraries } from '@/lib/libraries'
import { libraryIcon } from '@/lib/libraryIcons'
import { useServers } from '@/lib/servers'
import { arrange, DEFAULT_SIDEBAR, libraryEntry, moved, useSidebar } from '@/lib/sidebar'
import { cn } from '@/lib/utils'

type Row = { id: string; label: string; detail?: string; icon: ComponentType<{ className?: string }> }

/** The sidebar as this person wants it: what shows and in which order. Kept with their account. */
export default function Page() {
  useTitle('Sidebar · Lithium')
  const [prefs, setPrefs] = useSidebar()
  const { libraries } = useLibraries()
  const servers = useServers()
  const several = servers.length > 1
  const rows: Row[] = [
    { id: 'home', label: 'Home', icon: Home },
    ...libraries.map((l) => ({ id: libraryEntry(l.server, l.id), label: l.name, detail: several ? servers.find((s) => s.key === l.server)?.name : undefined, icon: libraryIcon(l) })),
    { id: 'playlists', label: 'Playlists', icon: ListMusic },
  ]
  const { all } = arrange(rows, prefs)
  const ids = all.map((r) => r.id)
  const move = (id: string, by: number) => setPrefs({ ...prefs, order: moved(ids, id, by) })
  const list = useRef<HTMLOListElement>(null)
  const { drag, startDrag, gapAt } = useDragReorder(list, (id, to) => move(id, to - ids.indexOf(id)))
  const show = (id: string, on: boolean) => setPrefs({ ...prefs, hidden: on ? prefs.hidden.filter((h) => h !== id) : [...prefs.hidden, id] })

  return (
    <SettingsLayout title="Sidebar" description="What your sidebar shows, and in which order. It follows you on every device; each profile has its own.">
      <ol ref={list} className="relative flex flex-col gap-1" aria-label="Sidebar entries">
        {all.map((row, index) => {
          const floating = drag?.key === row.id
          const at = gapAt(row.id, index, all.length)
          const gap = drag && <li aria-hidden className={GAP_CLASS} style={{ height: drag.height }} />
          const shown = !prefs.hidden.includes(row.id)
          return (
            <Fragment key={row.id}>
              {at.before && gap}
              <li
                data-row={row.id}
                onPointerDown={startDrag(row.id, index)}
                style={floating ? { top: drag.top, height: drag.height } : undefined}
                className={cn(
                  'flex items-center gap-3 rounded-lg bg-background px-3 py-2 select-none',
                  floating && 'absolute inset-x-0 z-10 cursor-grabbing opacity-80 shadow-lg ring-1 ring-primary/50',
                  !shown && 'text-muted-foreground',
                )}
              >
                <GripVertical data-grip className="size-4 flex-none cursor-grab text-muted-foreground" aria-hidden="true" />
                <row.icon className="size-5 flex-none" />
                <span className="min-w-0 flex-1 truncate">
                  {row.label}
                  {row.detail && <span className="text-muted-foreground"> · {row.detail}</span>}
                </span>
                <Button data-act variant="ghost" size="icon" className="size-8" aria-label={`Move ${row.label} up`} disabled={index === 0} onClick={() => move(row.id, -1)}>
                  <ArrowUp />
                </Button>
                <Button data-act variant="ghost" size="icon" className="size-8" aria-label={`Move ${row.label} down`} disabled={index === all.length - 1} onClick={() => move(row.id, 1)}>
                  <ArrowDown />
                </Button>
                <Switch data-act checked={shown} onCheckedChange={(on) => show(row.id, on)} aria-label={`Show ${row.label}`} />
              </li>
              {at.after && gap}
            </Fragment>
          )
        })}
      </ol>
      <Button variant="ghost" className="mt-6" onClick={() => setPrefs({ ...DEFAULT_SIDEBAR, playlists_open: prefs.playlists_open })}>
        Back to the usual order
      </Button>
    </SettingsLayout>
  )
}
