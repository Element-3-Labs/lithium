import { formatBytes, plural } from '@lithium/core'
import { FilePlus, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import ImportForm from '@/components/import/ImportForm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { accept, isMedia } from '@/lib/importFiles'
import { useLibraries } from '@/lib/libraries'
import { addFiles, guardUploads, importDialog, mediaImports, setImportNav } from '@/lib/mediaImport'
import { useNav } from '@/lib/nav'

/**
 * "Import media": files from this computer go into a library, each title matched to its provider's
 * or described by hand. The files upload while the form is filled in, and go on when the dialog is
 * closed (see `ImportPill`).
 */
export default function ImportDialog() {
  const open = importDialog.use()
  const nav = useNav()
  const navRef = useRef(nav)
  navRef.current = nav
  useEffect(() => setImportNav((path) => navRef.current(path)), [])
  useEffect(guardUploads, [])
  return (
    <Dialog open={!!open} onOpenChange={(v) => !v && importDialog.set(null)}>
      {open && (
        <DialogContent className="p-8 sm:max-w-3xl">
          <Content server={open.server} library={open.library} files={open.files} />
        </DialogContent>
      )}
    </Dialog>
  )
}

function Content({ server, library, files }: { server: string; library?: number; files?: File[] }) {
  const all = mediaImports.use().filter((i) => i.server === server)
  const waiting = all.filter((i) => !i.described)
  // Titles described since the dialog opened, to count where this one is.
  const [handled, setHandled] = useState(0)
  const [choosing, setChoosing] = useState(false)
  // Files given while others wait (dropped on the app): their library is asked first.
  const [given, setGiven] = useState(files)
  useEffect(() => setGiven(files), [files])
  const current = waiting[0]

  if (!current || choosing || given?.length) {
    return (
      <ChooseFiles
        server={server}
        library={library}
        files={given}
        onAdded={() => {
          setChoosing(false)
          setGiven(undefined)
          setHandled(0)
        }}
      />
    )
  }
  return (
    <ImportForm
      key={current.key}
      item={current}
      position={handled + 1}
      total={handled + waiting.length}
      onMore={() => setChoosing(true)}
      onDone={() => {
        setHandled((n) => n + 1)
        if (waiting.length === 1) importDialog.set(null)
      }}
    />
  )
}

/** The library, then the files: from the picker, or already dropped on the app. */
function ChooseFiles({ server, library, files, onAdded }: { server: string; library?: number; files?: File[]; onAdded: () => void }) {
  const { libraries } = useLibraries()
  // Radio stations and streaming libraries have no folder to put files in.
  const options = libraries.filter((l) => l.server === server && l.kind !== 'radio' && l.source !== 'indexers')
  // Dropped files go first to a library that takes them.
  const fitting = options.filter((l) => !files?.length || files.some((f) => isMedia(l.kind, f.name)))
  const [picked, setPicked] = useState<number | null>(library ?? null)
  const target = fitting.find((l) => l.id === picked) ?? fitting[0]
  const input = useRef<HTMLInputElement>(null)

  function add(list: File[]) {
    if (!target || !list.length) return
    const skipped = addFiles(server, { id: target.id, name: target.name, kind: target.kind }, list)
    if (skipped.length === list.length) return void toast.error(`${target.name} can’t take ${list.length === 1 ? list[0]!.name : 'these files'}.`)
    if (skipped.length) toast(`Left out: ${skipped.map((f) => f.name).join(', ')}`)
    onAdded()
  }

  return (
    <div className="flex flex-col gap-6">
      <DialogHeader>
        <DialogTitle className="text-xl">Import media</DialogTitle>
        <DialogDescription>Copies files from this computer into a library on the server, named and with their info. Your own files are not touched.</DialogDescription>
      </DialogHeader>
      {!target ? (
        <p className="text-muted-foreground">{options.length ? 'No library here takes these files.' : 'Add a library with a folder first: that’s where the files go.'}</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <Label htmlFor="import-library">Library</Label>
            <Choice id="import-library" value={String(target.id)} onChange={(v) => setPicked(Number(v))} options={fitting.map((l) => ({ value: String(l.id), label: l.name }))} className="h-11 w-full" />
            <p className="text-sm text-muted-foreground">{HINT[target.kind]}</p>
          </div>
          <input
            ref={input}
            type="file"
            multiple
            accept={accept(target.kind)}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            data-import-files
            onChange={(e) => {
              add([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
          {files?.length ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <span className="min-w-0 truncate text-sm">
                {files.length === 1 ? files[0]!.name : plural(files.length, 'file')} <span className="text-muted-foreground">{formatBytes(files.reduce((sum, f) => sum + f.size, 0))}</span>
              </span>
              <Button size="lg" autoFocus onClick={() => add(files)}>
                <Upload /> Upload
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4">
              <Button size="lg" autoFocus onClick={() => input.current?.click()}>
                <FilePlus /> Choose files…
              </Button>
              <span className="text-sm text-muted-foreground">Or drop them on the window.</span>
            </div>
          )}
        </>
      )}
    </div>
  )
}

const HINT: Record<string, string> = {
  movies: 'Each video is a movie. Its subtitles come along when they’re named after it.',
  shows: 'All the videos chosen together are episodes of one show.',
  other: 'Each video is a title of its own. Its subtitles come along when they’re named after it.',
  music: 'All the tracks chosen together are one album.',
}
