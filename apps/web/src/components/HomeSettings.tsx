import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import PlaylistHomeSettings from '@/components/playlists/PlaylistHomeSettings'
import { Switch } from '@/components/ui/switch'
import { homeSections, PER_ROW, setHomeSections } from '@/lib/homeSections'
import { openSidebarSettings } from '@/lib/sidebar'
import { cn } from '@/lib/utils'

const ROWS = [
  { key: 'available', label: 'Now available', help: 'What you asked for that has arrived.' },
  { key: 'next', label: 'New episodes for you', help: 'The next episode of shows you’re watching.' },
  { key: 'coming', label: 'Coming this week', help: 'New episodes and movies from your libraries in the next 7 days.' },
  { key: 'top', label: 'Top watched', help: 'The movies and shows people watched most in the last 30 days.' },
  { key: 'listened', label: 'Top listened', help: 'The albums people played most in the last 30 days.' },
  { key: 'recent', label: 'Recently added', help: 'The newest movies and episodes.' },
  { key: 'rediscover', label: 'Rediscover', help: 'Well-rated titles you haven’t watched, new each day.' },
] as const

/** What Home shows (the person's, on every device): rows and titles per row. Library shelves follow the sidebar. */
export default function HomeSettings({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const sections = homeSections.use()
  const row = 'flex cursor-pointer items-center justify-between gap-4 rounded-lg bg-surface px-5 py-3'
  const heading = 'mt-2 text-sm font-medium text-muted-foreground'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto p-8 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl">Home settings</DialogTitle>
          <DialogDescription>Choose what Home shows. It follows you on every device.</DialogDescription>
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

        <h3 className={heading}>Library shelves</h3>
        <p className="text-sm text-muted-foreground">
          In the sidebar’s order, without the libraries it hides.{' '}
          <button
            type="button"
            aria-haspopup="dialog"
            className="text-primary underline underline-offset-4"
            // One dialog at a time: Home's closes, and the sidebar's gives the focus back to the page.
            onClick={() => {
              onOpenChange(false)
              openSidebarSettings(null)
            }}
          >
            Customize the sidebar
          </button>
        </p>
        <PlaylistHomeSettings />
      </DialogContent>
    </Dialog>
  )
}
