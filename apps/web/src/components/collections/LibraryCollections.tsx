import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import CollectionDialog from '@/components/collections/CollectionDialog'
import CollectionTile from '@/components/collections/CollectionTile'
import Row from '@/components/Row'
import { Button } from '@/components/ui/button'
import { collectionPath } from '@/lib/collections'
import { useNav } from '@/lib/nav'
import { api } from '@/lib/servers'

/**
 * A movie, show or video library's collections, in a row above its titles; admins get "New
 * collection". Nothing shows when there are none and the person can't make one.
 */
export default function LibraryCollections({ server, library, kind, admin }: { server: string; library: number; kind: string; admin: boolean }) {
  const navigate = useNav()
  const [collections, setCollections] = useState<Schemas['Collection'][]>([])
  const [making, setMaking] = useState(false)
  useEffect(() => {
    let live = true
    unwrap(api(server).GET('/api/v1/libraries/{id}/collections', { params: { path: { id: library } } }))
      .then((list) => live && setCollections(list))
      .catch(() => live && setCollections([]))
    return () => {
      live = false
    }
  }, [server, library])

  if (!collections.length && !admin) return null
  const make = admin && (
    <Button variant="secondary" onClick={() => setMaking(true)}>
      <Plus /> New collection
    </Button>
  )
  return (
    <>
      {collections.length ? (
        <Row id={`collections-${library}`} title="Collections" more={make} tiles={collections.map((c) => <CollectionTile key={c.id} server={server} collection={c} />)} />
      ) : (
        <div className="flex">{make}</div>
      )}
      {making && (
        <CollectionDialog
          server={server}
          library={library}
          kind={kind}
          open
          onOpenChange={setMaking}
          onSaved={(made) => navigate(collectionPath(server, made.id))}
        />
      )}
    </>
  )
}
