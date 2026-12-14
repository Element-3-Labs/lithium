import { MonitorSmartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { controlling, otherApps, playingOf, releaseControl, takeControl, tooOld } from '@/lib/remote'
import { cn } from '@/lib/utils'

const HERE = 'here'

/**
 * "Your other apps" in a player: the app its controls drive, this one or another of the person's
 * open apps. Shown while there is another app to control. `onLeave` runs before control moves away
 * (a full-screen video closes first).
 */
export default function AppPicker({ large, onLeave }: { large?: boolean; onLeave?: () => void }) {
  const apps = otherApps.use()?.filter((a) => !tooOld(a)) ?? []
  const held = controlling.use()
  if (!apps.length && !held) return null
  const choose = (value: string) => {
    if (value === HERE) return releaseControl()
    const chosen = apps.find((a) => String(a.id) === value)
    if (!chosen || chosen.id === held?.id) return
    onLeave?.()
    takeControl(chosen)
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size={large ? 'icon-lg' : 'icon'}
          aria-label={held ? `Your other apps: controlling ${held.device}` : 'Your other apps'}
          title={held ? `Controlling ${held.device}` : 'Control another app'}
          className={cn(held && 'w-auto gap-2 px-2 text-primary hover:text-primary')}
        >
          <MonitorSmartphone className="size-5" />
          {held && <span className="hidden max-w-36 truncate text-sm font-medium lg:inline">{held.device}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="min-w-72">
        <DropdownMenuLabel>Control</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={held ? String(held.id) : HERE} onValueChange={choose}>
          <DropdownMenuRadioItem value={HERE}>This app</DropdownMenuRadioItem>
          {apps.map((a) => {
            const playing = playingOf(a)
            return (
              <DropdownMenuRadioItem key={a.id} value={String(a.id)}>
                <span className="min-w-0">
                  <span className="block truncate">{a.device}</span>
                  <span className="block truncate text-xs text-muted-foreground">{playing ? `${playing.paused ? 'Paused' : 'Playing'} · ${playing.title}` : 'Nothing playing'}</span>
                </span>
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
