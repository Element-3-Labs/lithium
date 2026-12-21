import { providerImage } from '@lithium/core'
import { Disc3, Film, MicVocal, Tv } from 'lucide-react'
import { cn } from '@/lib/utils'

/** A requested title's poster (an album's cover, an artist's picture), with an icon when there's none. */
export default function RequestCover({ url, kind, className }: { url?: string | null; kind: string; className?: string }) {
  const shape = kind === 'artist' ? 'aspect-square !rounded-full' : kind === 'album' ? 'aspect-square' : 'aspect-[2/3]'
  const Icon = kind === 'artist' ? MicVocal : kind === 'album' ? Disc3 : kind === 'show' ? Tv : Film
  return url ? (
    <img
      src={providerImage(url, 154)}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={(e) => e.currentTarget.removeAttribute('src')}
      className={cn('shrink-0 rounded-md bg-surface-raised object-cover', shape, className)}
    />
  ) : (
    <span className={cn('grid shrink-0 place-items-center rounded-md bg-surface-raised text-muted-foreground', shape, className)}>
      <Icon className="size-5" />
    </span>
  )
}
