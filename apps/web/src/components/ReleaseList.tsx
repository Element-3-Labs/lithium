import type { Schemas } from '@lithium/api-client'
import { formatBytes, plural, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import GrabButton, { toastGrabbed } from '@/components/GrabButton'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useNav } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'

/** Releases for a wanted movie, episode or season, judged by its profile with how sure Lithium is of the title, each grabbable. */
export default function ReleaseList({ wantedId, season, episode, onGrabbed }: { wantedId: number; season?: number | null; episode?: number | null; onGrabbed?: () => void }) {
  const [releases, setReleases] = useState<Schemas['FoundRelease'][] | null>(null)
  const [error, setError] = useState('')
  const [grabbing, setGrabbing] = useState<string | null>(null)
  const [grabbed, setGrabbed] = useState<Set<string>>(new Set())
  const navigate = useNav()
  const key = useServerKey()

  useEffect(() => {
    const query = { season: season ?? undefined, episode: episode ?? undefined }
    unwrap(api().GET('/api/v1/wanted/{id}/releases', { params: { path: { id: wantedId }, query } })).then(setReleases, (e: Error) => setError(e.message))
  }, [])

  async function grab(r: Schemas['FoundRelease']) {
    if (!r.download) return
    setGrabbing(r.guid)
    try {
      await unwrap(
        api().POST('/api/v1/downloads', {
          body: {
            link: r.download,
            protocol: r.protocol,
            release_title: r.title,
            indexer_id: r.indexer_id,
            size: r.size ?? undefined,
            guid: r.guid,
            wanted_id: wantedId,
            season: season ?? undefined,
            episodes: episode != null ? [episode] : undefined,
          },
        }),
      )
      setGrabbed((done) => new Set(done).add(r.guid))
      toastGrabbed(r.title, () => void navigate(serverPath(key, '/downloads')))
      onGrabbed?.()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setGrabbing(null)
    }
  }

  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      {error ? (
        <p className="text-sm text-danger" role="alert">{error}</p>
      ) : !releases ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {[1, 2, 3].map((n) => <Skeleton key={n} className="h-12 rounded-md" />)}
        </div>
      ) : !releases.length ? (
        <p className="text-sm text-muted-foreground">Your indexers have nothing for this.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {releases.slice(0, 50).map((r) => (
            <li key={r.guid} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-3 py-2 odd:bg-background">
              <span className="min-w-0 flex-1 break-all">{r.title}</span>
              <span className="text-muted-foreground tabular-nums">{r.size ? formatBytes(r.size) : ''}</span>
              {r.seeders != null && <span className="text-muted-foreground tabular-nums">{plural(r.seeders, 'seeder')}</span>}
              <span className="text-muted-foreground">{r.indexer}</span>
              {r.download && r.protocol === 'torrent' ? (
                <GrabButton primary={r.decision?.accepted} state={grabbed.has(r.guid) ? 'added' : r.in_downloads ? 'in-downloads' : grabbing === r.guid ? 'busy' : 'idle'} onClick={() => void grab(r)} />
              ) : (
                <span className="text-xs text-muted-foreground">Usenet isn't supported yet</span>
              )}
              {r.decision && (
                <span className={`w-full text-xs ${r.decision.accepted ? 'text-success' : 'text-muted-foreground'}`}>
                  {r.decision.accepted ? `Fits the profile · ${r.decision.quality}` : r.decision.rejections.join(' · ')}
                </span>
              )}
              {r.confidence != null && (
                <span className="w-full text-xs text-muted-foreground">
                  Confidence {r.confidence}: {r.confidence_reasons.join(' · ')}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
