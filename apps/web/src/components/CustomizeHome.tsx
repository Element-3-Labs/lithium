import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { homeSections, setHomeSections } from '@/lib/homeSections'
import { type Library, libraryRef } from '@/lib/libraries'
import { useServers } from '@/lib/servers'

const ROWS = [
  { key: 'next', label: 'New episodes for you', help: 'The next episode of shows you’re watching.' },
  { key: 'top', label: 'Top watched', help: 'What people watched most in the last 30 days.' },
  { key: 'recent', label: 'Recently added', help: 'The newest movies and episodes.' },
  { key: 'rediscover', label: 'Rediscover', help: 'Well-rated titles you haven’t watched, new each day.' },
] as const

/** Switches Home rows and library shelves on or off, on this device. */
export default function CustomizeHome({ open, onOpenChange, libraries, several }: { open: boolean; onOpenChange: (open: boolean) => void; libraries: Library[]; several: boolean }) {
  const sections = homeSections.use()
  const servers = useServers()
  const row = 'flex cursor-pointer items-center justify-between gap-4 rounded-lg bg-surface px-5 py-3'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Customize home</DialogTitle>
          <DialogDescription>Choose what Home shows on this device.</DialogDescription>
        </DialogHeader>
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
            <h3 className="mt-2 text-sm font-medium text-muted-foreground">Library shelves</h3>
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
      </DialogContent>
    </Dialog>
  )
}
