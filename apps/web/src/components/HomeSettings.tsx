import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import PlaylistHomeSettings from '@/components/playlists/PlaylistHomeSettings'
import { Switch } from '@/components/ui/switch'
import { homeSections, PER_ROW, setHomeSections } from '@/lib/homeSections'
import { type Library, libraryRef } from '@/lib/libraries'
import { useServers } from '@/lib/servers'
import { cn } from '@/lib/utils'

const ROWS = [
  { key: 'available', label: 'Now available', help: 'What you asked for that has arrived.' },
  { key: 'next', label: 'New episodes for you', help: 'The next episode of shows you’re watching.' },
  { key: 'coming', label: 'Coming this week', help: 'New episodes and movies from your libraries in the next 7 days.' },
  { key: 'top', label: 'Top watched', help: 'What people watched most in the last 30 days.' },
  { key: 'recent', label: 'Recently added', help: 'The newest movies and episodes.' },
  { key: 'rediscover', label: 'Rediscover', help: 'Well-rated titles you haven’t watched, new each day.' },
] as const

/** What Home shows on this device: rows, library shelves and titles per row. */
export default function HomeSettings({ open, onOpenChange, libraries, several }: { open: boolean; onOpenChange: (open: boolean) => void; libraries: Library[]; several: boolean }) {
  const sections = homeSections.use()
  const servers = useServers()
  const row = 'flex cursor-pointer items-center justify-between gap-4 rounded-lg bg-surface px-5 py-3'
  const heading = 'mt-2 text-sm font-medium text-muted-foreground'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Home settings</DialogTitle>
          <DialogDescription>Choose what Home shows on this device.</DialogDescription>
        </DialogHeader>

        <h3 id="per-row" className={heading}>
          Titles per row
        </h3>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="per-row">
          {PER_ROW.map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={sections.perRow === n}
              className={cn(
                'rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground',
                sections.perRow === n && 'bg-surface-raised font-medium text-foreground',
              )}
              onClick={() => setHomeSections({ perRow: n })}
            >
              {n}
            </button>
          ))}
        </div>

        <h3 className={heading}>Sections</h3>
        <ul className="flex flex-col gap-2">
          {ROWS.map((r) => (
            <li key={r.key}>
              <label className={row}>
                <span className="min-w-0">
                  <span className="block font-medium">{r.label}</span>
                  <span className="block text-sm text-muted-foreground">{r.help}</span>
                </span>
                <Switch checked={sections[r.key]} onCheckedChange={(on) => setHomeSections({ [r.key]: on })} aria-label={r.label} />
              </label>
            </li>
          ))}
        </ul>

        {libraries.length > 0 && (
          <>
            <h3 className={heading}>Library shelves</h3>
            <ul className="flex flex-col gap-2">
              {libraries.map((library) => {
                const ref = libraryRef(library)
                const name = several ? `${library.name} · ${servers.find((s) => s.key === library.server)?.name ?? ''}` : library.name
                return (
                  <li key={ref}>
                    <label className={row}>
                      <span className="min-w-0 truncate font-medium">{name}</span>
                      <Switch
                        checked={!sections.hiddenLibraries.includes(ref)}
                        onCheckedChange={(on) =>
                          setHomeSections({ hiddenLibraries: on ? sections.hiddenLibraries.filter((r) => r !== ref) : [...sections.hiddenLibraries, ref] })
                        }
                        aria-label={name}
                      />
                    </label>
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <PlaylistHomeSettings />
      </DialogContent>
    </Dialog>
  )
}
