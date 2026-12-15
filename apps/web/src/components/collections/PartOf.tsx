import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Layers } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { collectionPath } from '@/lib/collections'
import { Link } from '@/lib/nav'
import { api } from '@/lib/servers'

/** "Part of" the collections a title is in, each linking to its page; nothing when it's in none. */
export default function PartOf({ server, item, version = 0 }: { server: string; item: number; version?: number }) {
  const [collections, setCollections] = useState<Schemas['Collection'][]>([])
  useEffect(() => {
    let live = true
    unwrap(api(server).GET('/api/v1/items/{id}/collections', { params: { path: { id: item } } }))
      .then((list) => live && setCollections(list))
      .catch(() => live && setCollections([]))
    return () => {
      live = false
    }
  }, [server, item, version])
  if (!collections.length) return null
  return (
    <p className="flex items-center gap-2 text-muted-foreground">
      <Layers className="size-4 flex-none" aria-hidden />
      <span>
        Part of{' '}
        {collections.map((c, i) => (
          <Fragment key={c.id}>
            {i > 0 && ', '}
            <Link to={collectionPath(server, c.id)} className="font-medium text-foreground hover:underline">
              {c.name}
            </Link>
          </Fragment>
        ))}
      </span>
    </p>
  )
}
