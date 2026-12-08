// Props: `kind`/`onKindChange`, `name`/`onNameChange`, `folders`/`onFoldersChange` (Vue `v-model:x`), `kindLocked?`.
import type { Schemas } from '@lithium/api-client'
import { Clapperboard, Film, FolderOpen, HardDrive, Music, Radio, Tv, X } from 'lucide-react'
import { useState } from 'react'
import FolderPicker, { FolderWarning } from '@/components/FolderPicker'
import NetworkShares from '@/components/NetworkShares'
import { Dialog, DialogDescription, DialogHeader, DialogScrollContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAdvanced } from '@/lib/session'
import { isShareFolder } from '@/lib/shares'
import { cn } from '@/lib/utils'

type Kind = Schemas['LibraryKind']
type Source = Schemas['LibrarySource']

const kinds = [
  { value: 'movies', label: 'Movies', icon: Film },
  { value: 'shows', label: 'TV shows', icon: Tv },
  { value: 'music', label: 'Music', icon: Music },
  { value: 'other', label: 'Other videos', icon: Clapperboard },
  { value: 'radio', label: 'Radio', icon: Radio },
] as const
export const defaultNames: Record<Kind, string> = { movies: 'Movies', shows: 'TV Shows', music: 'Music', other: 'Home Videos', radio: 'Radio' }

/** "TV · in media" instead of a full server path (the path stays in the tooltip and Advanced view). */
function folderLabel(path: string) {
  const parts = path.split(/[\\/]/).filter(Boolean)
  const name = parts.at(-1) ?? path
  // smb://nas/share/Music: "Music · on share (network share)"; the share itself: "share · on nas".
  if (isShareFolder(path)) return parts.length > 3 ? `${name} · on ${parts[2]} (network share)` : `${name} · on ${parts[1]}`
  return parts.length > 1 ? `${name} · in ${parts.at(-2)}` : name
}

/** Kind, name and folders of a library. Kind is fixed once the library exists. */
export default function LibraryFields(props: {
  kind: Kind
  onKindChange: (kind: Kind) => void
  name: string
  onNameChange: (name: string) => void
  folders: string[]
  onFoldersChange: (folders: string[]) => void
  kindLocked?: boolean
  /** Folders (default), or the server's indexers (a streaming library: movies and shows only). */
  source?: Source
  onSourceChange?: (source: Source) => void
  /** An indexer is enabled, so a streaming library can be made. */
  canStream?: boolean
}) {
  const { kind, name, folders, kindLocked } = props
  const source = props.source ?? 'folders'
  const streamable = kind === 'movies' || kind === 'shows'
  const streaming = source === 'indexers'
  const [picking, setPicking] = useState(folders.length === 0)
  const [advanced] = useAdvanced()
  const [sharesOpen, setSharesOpen] = useState(false)
  // Bumped when the shares dialog closes: the picker lists the shares again.
  const [sharesSeen, setSharesSeen] = useState(0)

  function chooseKind(value: Kind) {
    if (!name || Object.values(defaultNames).includes(name)) props.onNameChange(defaultNames[value])
    props.onKindChange(value)
    // Music and other videos come from folders only.
    if (value !== 'movies' && value !== 'shows') props.onSourceChange?.('folders')
  }
  // Folders chosen although media doesn't belong there (a system folder…), with the reason.
  const [warnings, setWarnings] = useState<Record<string, string>>({})
  function addFolder(path: string, warning?: string) {
    if (!folders.includes(path)) props.onFoldersChange([...folders, path])
    if (warning) setWarnings((w) => ({ ...w, [path]: warning }))
    setPicking(false)
  }
  const warned = folders.filter((f) => warnings[f])

  // Buttons are type="button": these fields sit inside a form and must not submit it.
  return (
    <div className="flex flex-col gap-6">
      {!kindLocked && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium">What's in it?</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {kinds.map((option) => (
              <button
                key={option.value}
                type="button"
                className={cn(
                  'flex flex-col items-center gap-2 rounded-lg border px-3 py-4 text-sm transition-colors hover:bg-foreground/10',
                  kind === option.value ? 'border-primary bg-surface-raised text-foreground' : 'text-muted-foreground',
                )}
                aria-pressed={kind === option.value}
                onClick={() => chooseKind(option.value)}
              >
                <option.icon className={cn('size-6', kind === option.value && 'text-primary')} />
                {option.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {!kindLocked && streamable && props.canStream && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium">Where do the titles come from?</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { value: 'folders', label: 'Folders', help: 'Files you have, on this server or a network share.', icon: FolderOpen },
                { value: 'indexers', label: 'Your indexers (streaming)', help: 'Titles found on your indexers, streamed when played.', icon: Radio },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                className={cn(
                  'flex items-start gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors hover:bg-foreground/10',
                  source === option.value ? 'border-primary bg-surface-raised text-foreground' : 'text-muted-foreground',
                )}
                aria-pressed={source === option.value}
                onClick={() => props.onSourceChange?.(option.value)}
              >
                <option.icon className={cn('mt-0.5 size-5 flex-none', source === option.value && 'text-primary')} />
                <span>
                  <span className="block font-medium text-foreground">{option.label}</span>
                  <span className="block text-muted-foreground">{option.help}</span>
                </span>
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="library-name">Name</Label>
        <Input id="library-name" value={name} onChange={(e) => props.onNameChange(e.target.value)} required maxLength={100} className="h-11" />
      </div>

      {kind === 'radio' && <p className="text-sm text-muted-foreground">No folders: once the library exists, add its stations from the station directory or by their address.</p>}

      {!streaming && kind !== 'radio' && (
      <div className="flex flex-col gap-3">
        <Label>Folders</Label>
        {folders.length > 0 && (
          <ul className="flex flex-col gap-2">
            {folders.map((folder) => (
              <li key={folder} className="flex items-center gap-3 rounded-md bg-background px-4 py-2.5 text-sm">
                <span className="flex-1 truncate" title={folder}>
                  {advanced ? folder : folderLabel(folder)}
                </span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${folder}`} onClick={() => props.onFoldersChange(folders.filter((f) => f !== folder))}>
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {warned.map((folder) => (
          <FolderWarning key={folder} path={folder} warning={warnings[folder]!} />
        ))}
        {picking ? (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="text-sm text-muted-foreground">Media on a NAS or another computer?</p>
              <Button type="button" variant="secondary" size="sm" onClick={() => setSharesOpen(true)}>
                <HardDrive />
                Network shares
              </Button>
            </div>
            <FolderPicker key={sharesSeen} onChoose={addFolder} shares />
            <Dialog
              open={sharesOpen}
              onOpenChange={(open) => {
                setSharesOpen(open)
                if (!open) setSharesSeen((n) => n + 1)
              }}
            >
              <DialogScrollContent className="max-w-2xl bg-surface">
                <DialogHeader>
                  <DialogTitle>Network shares</DialogTitle>
                  <DialogDescription>Folders on a NAS or another computer (SMB). Add one, then pick its folders under “Where”.</DialogDescription>
                </DialogHeader>
                <NetworkShares />
              </DialogScrollContent>
            </Dialog>
          </>
        ) : (
          <Button type="button" variant="outline" className="self-start" onClick={() => setPicking(true)}>
            Add another folder
          </Button>
        )}
      </div>
      )}
    </div>
  )
}
