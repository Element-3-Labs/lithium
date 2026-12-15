import type { Schemas } from '@lithium/api-client'
import { Layers } from 'lucide-react'
import { collectionPath } from '@/lib/collections'
import { ServerImg } from '@/lib/image'
import { Link } from '@/lib/nav'

/** A collection in a row: its first poster over two edges of the next ones (a stack), its name and size. */
export default function CollectionTile({ server, collection }: { server: string; collection: Schemas['Collection'] }) {
  const [first] = collection.covers
  return (
    <Link to={collectionPath(server, collection.id)} data-media className="group flex flex-col gap-2 rounded-lg outline-offset-4">
      <span className="relative block aspect-[2/3]">
        <span className="absolute inset-x-3 -top-2 h-4 rounded-t-lg bg-surface-raised/70" aria-hidden />
        <span className="absolute inset-x-1.5 -top-1 h-4 rounded-t-lg bg-surface-raised" aria-hidden />
        <span className="relative grid size-full place-items-center overflow-hidden rounded-lg bg-surface-raised shadow-md transition-transform group-hover:scale-[1.03] motion-reduce:transition-none">
          {first ? <ServerImg server={server} src={first} width={320} alt="" className="size-full object-cover" /> : <Layers className="size-1/3 text-muted-foreground" aria-hidden />}
        </span>
      </span>
      <span className="truncate font-medium">{collection.name}</span>
      <span className="-mt-2 text-sm text-muted-foreground">{collection.item_count === 1 ? '1 title' : `${collection.item_count} titles`}</span>
    </Link>
  )
}
