import type { Schemas } from '@lithium/api-client'
import { type InfoFile, mediaInfoSections, unwrap } from '@lithium/core'
import { Fragment, useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/servers'
import { createStore } from '@/lib/store'

/** The item whose media info shows, from any menu (`itemActions` runs outside React too). */
const shown = createStore<{ server: string; id: number } | null>(null)
export const showMediaInfo = (server: string, id: number) => shown.set({ server, id })

type Loaded = { item: Schemas['ItemDetail']; files: InfoFile[] }

/** "Media info": what the item is, its files, and their video, audio and subtitle streams (mounted once, in the layout). */
export default function MediaInfoDialog() {
  const which = shown.use()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setLoaded(null)
    setError('')
    if (!which) return
    let live = true
    const client = api(which.server)
    void (async () => {
      try {
        const item = await unwrap(client.GET('/api/v1/items/{id}', { params: { path: { id: which.id } } }))
        const blank = item.files.map((file) => ({ file, info: null }))
        if (!live) return
        // The item first; each file's streams as the server reads them (a file it can't read keeps its name and size).
        setLoaded({ item, files: blank })
        const files = await Promise.all(
          item.files.map(async (file) => ({ file, info: await unwrap(client.GET('/api/v1/files/{id}/info', { params: { path: { id: file.id } } })).catch(() => null) })),
        )
        if (live) setLoaded({ item, files })
      } catch (e) {
        if (live) setError((e as Error).message)
      }
    })()
    return () => {
      live = false
    }
  }, [which])

  const sections = loaded ? mediaInfoSections(loaded.item, loaded.files) : []
  return (
    <Dialog open={!!which} onOpenChange={(open) => !open && shown.set(null)}>
      <DialogContent className="flex max-h-[85dvh] flex-col p-8 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{loaded?.item.title ?? 'Media info'}</DialogTitle>
          <DialogDescription>Media info</DialogDescription>
        </DialogHeader>
        {/* Focusable, so arrow keys and a remote scroll it. */}
        <div data-arrival tabIndex={0} className="-mx-2 flex flex-col gap-6 overflow-y-auto rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">
          {error ? (
            <p className="text-sm text-destructive">Couldn’t load it: {error}</p>
          ) : !loaded ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            sections.map((section) => (
              <section key={section.title} aria-label={section.title} className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">{section.title}</h3>
                <dl className="grid grid-cols-[7rem_1fr] gap-x-6 gap-y-2 text-sm">
                  {section.rows.map(([label, value]) => (
                    <Fragment key={label}>
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="break-words">{value}</dd>
                    </Fragment>
                  ))}
                </dl>
              </section>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
