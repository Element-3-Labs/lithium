import { plural, unwrap } from '@lithium/core'
import { ChevronDown, Plus, RefreshCw, Upload } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import AccessDialog from '@/components/AccessDialog'
import LibraryCard from '@/components/LibraryCard'
import LibraryDialog from '@/components/LibraryDialog'
import OrganizeDialog from '@/components/OrganizeDialog'
import ScanHook from '@/components/ScanHook'
import SetupBanner from '@/components/SetupBanner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { type Library, libraries as libraryStore, refreshLibraries, useLibraries } from '@/lib/libraries'
import { canImport, openImport } from '@/lib/mediaImport'
import { useServerKey } from '@/lib/serverPaths'

export default function Page() {
  useTitle('Libraries · Lithium')
  const [searchParams] = useSearchParams()
  const key = useServerKey()
  const { libraries: all, loaded } = useLibraries()
  const libraries = all.filter((l) => l.server === key)
  const [adding, setAdding] = useState(searchParams.get('add') === '1')
  const [editing, setEditing] = useState<Library | null>(null)
  const [sharing, setSharing] = useState<Library | null>(null)
  const [removing, setRemoving] = useState<Library | null>(null)
  const [organizing, setOrganizing] = useState<Library | null>(null)
  const [removeWritten, setRemoveWritten] = useState(false)
  const refresh = () => void refreshLibraries(key)

  async function rescan(library: Library) {
    await unwrap(api().POST('/api/v1/libraries/{id}/scan', { params: { path: { id: library.id } } }))
    libraryStore.list.set((list) => list.map((l) => (l.server === key && l.id === library.id ? { ...l, scanning: true } : l)))
    toast(`Looking for new files in ${library.name}.`)
  }

  /** Refreshes metadata of one library, or of all when `library` is null. */
  async function refreshInfo(library: Library | null, mode: 'missing' | 'replace') {
    try {
      const client = api()
      const { items } = library
        ? await unwrap(client.POST('/api/v1/libraries/{id}/metadata/refresh', { params: { path: { id: library.id }, query: { mode } } }))
        : await unwrap(client.POST('/api/v1/metadata/refresh', { params: { query: { mode } } }))
      const where = library ? library.name : 'all libraries'
      toast(items ? `Refreshing info for ${plural(items, 'item')} in ${where}.` : `Nothing is missing in ${where}.`)
      await refreshLibraries(key)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function remove() {
    const library = removing
    if (!library) return
    try {
      await unwrap(api().DELETE('/api/v1/libraries/{id}', { params: { path: { id: library.id }, query: { remove_written_files: removeWritten } } }))
      setRemoveWritten(false)
      await refreshLibraries(key)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <SetupBanner server={key} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Libraries</h2>
          <p className="mt-2 text-muted-foreground">The folders Lithium watches, and how each one is doing.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {libraries.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="lg" variant="secondary">
                  <RefreshCw /> Refresh all info <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-64">
                <DropdownMenuItem className="flex-col items-start" onSelect={() => void refreshInfo(null, 'missing')}>
                  Fill in missing info<span className="text-xs text-muted-foreground">Quick: only what’s absent</span>
                </DropdownMenuItem>
                <DropdownMenuItem className="flex-col items-start" onSelect={() => void refreshInfo(null, 'replace')}>
                  Replace all info<span className="text-xs text-muted-foreground">Downloads everything again</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {canImport() && libraries.some((l) => l.kind !== 'radio' && l.source !== 'indexers') && (
            <Button size="lg" variant="secondary" onClick={() => openImport(key)}>
              <Upload /> Import media
            </Button>
          )}
          <Button size="lg" onClick={() => setAdding(true)}>
            <Plus /> Add library
          </Button>
        </div>
      </header>

      {!loaded ? (
        <div className="grid gap-6 @2xl:grid-cols-2 @6xl:grid-cols-3">
          {[1, 2].map((n) => (
            <Skeleton key={n} className="h-80 rounded-xl" />
          ))}
        </div>
      ) : libraries.length ? (
        <div className="grid gap-6 @2xl:grid-cols-2 @6xl:grid-cols-3">
          {libraries.map((library) => (
            <LibraryCard
              key={library.id}
              library={library}
              onEdit={() => setEditing(library)}
              onAccess={() => setSharing(library)}
              onRescan={() => void rescan(library)}
              onImport={canImport() ? () => openImport(key, library.id) : undefined}
              onOrganize={() => setOrganizing(library)}
              onRefresh={(mode) => void refreshInfo(library, mode)}
              onDelete={() => setRemoving(library)}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-start gap-4 rounded-xl bg-surface p-10">
          <h2 className="text-xl font-semibold">No libraries yet</h2>
          <p className="max-w-prose text-muted-foreground">A library is a folder of movies, shows, music or videos. Lithium watches it and picks up new files on its own.</p>
          <Button size="lg" onClick={() => setAdding(true)}>
            <Plus /> Add your first library
          </Button>
        </div>
      )}

      {libraries.length > 0 && <ScanHook />}

      <LibraryDialog open={adding} onOpenChange={setAdding} onSaved={refresh} />
      {editing && <LibraryDialog open onOpenChange={(v) => !v && setEditing(null)} library={editing} onSaved={refresh} />}
      {organizing && <OrganizeDialog open onOpenChange={(v) => !v && setOrganizing(null)} library={organizing} />}
      {sharing && <AccessDialog open onOpenChange={(v) => !v && setSharing(null)} library={sharing} />}
      <AlertDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent className="p-8">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Lithium stops showing this library and forgets its watch history. Your files on disk are not touched.</AlertDialogDescription>
          </AlertDialogHeader>
          {removing && (removing.artwork_storage === 'media' || removing.write_nfo) && (
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" checked={removeWritten} onChange={(e) => setRemoveWritten(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                Also remove the artwork and .nfo files Lithium added to its folders <span className="text-muted-foreground">(files you changed are kept)</span>
              </span>
            </label>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction className="bg-danger text-destructive-foreground hover:bg-danger/90" onClick={() => void remove()}>
              Remove library
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
