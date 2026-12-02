import { Clock, Heart, ListMusic, Sparkles } from 'lucide-react'
import { ServerImg } from '@/lib/image'
import { cn } from '@/lib/utils'

const ICONS = { favorites: Heart, later: Clock, smart: Sparkles, manual: ListMusic } as const

/** A playlist's cover: four posters in a square when it has them, else its first one, else its kind's icon. */
export default function PlaylistCover({ server, covers, kind, className }: { server: string; covers: string[]; kind: string; className?: string }) {
  const Icon = ICONS[kind as keyof typeof ICONS] ?? ListMusic
  const shown = covers.length >= 4 ? covers.slice(0, 4) : covers.slice(0, 1)
  return (
    <span className={cn('grid aspect-square overflow-hidden rounded-lg bg-surface-raised', shown.length === 4 && 'grid-cols-2', className)} aria-hidden>
      {shown.length ? (
        shown.map((src) => <ServerImg key={src} server={server} src={`${src}&width=320`} alt="" className="size-full object-cover" />)
      ) : (
        <span className="grid place-items-center text-muted-foreground">
          <Icon className="size-1/3" />
        </span>
      )}
    </span>
  )
}
