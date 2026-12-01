// Props: `kind`/`onKindChange`, `name`/`onNameChange`, `folders`/`onFoldersChange` (Vue `v-model:x`), `kindLocked?`.
import type { Schemas } from '@lithium/api-client'
import { Clapperboard, Film, Music, Tv, X } from 'lucide-react'
import { useState } from 'react'
import FolderPicker from '@/components/FolderPicker'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAdvanced } from '@/lib/session'
import { isShareFolder } from '@/lib/shares'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { cn } from '@/lib/utils'

type Kind = Schemas['LibraryKind']

const kinds = [
  { value: 'movies', label: 'Movies', icon: Film },
  { value: 'shows', label: 'TV shows', icon: Tv },
  { value: 'music', label: 'Music', icon: Music },
  { value: 'other', label: 'Other videos', icon: Clapperboard },
] as const
const defaultNames: Record<Kind, string> = { movies: 'Movies', shows: 'TV Shows', music: 'Music', other: 'Home Videos' }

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
}) {
  const { kind, name, folders, kindLocked } = props
  const [picking, setPicking] = useState(folders.length === 0)
  const [advanced] = useAdvanced()
  const serverKey = useServerKey()

  function chooseKind(value: Kind) {
    if (!name || Object.values(defaultNames).includes(name)) props.onNameChange(defaultNames[value])
    props.onKindChange(value)
  }
  function addFolder(path: string) {
    if (!folders.includes(path)) props.onFoldersChange([...folders, path])
    setPicking(false)
  }

  // Buttons are type="button": these fields sit inside a form and must not submit it.
  return (
    <div className="flex flex-col gap-6">
      {!kindLocked && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium">What's in it?</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {kinds.map((option) => (
              <button
                key={option.value}
                type="button"
                className={cn(
                  'flex flex-col items-center gap-2 rounded-lg border px-3 py-4 text-sm transition-colors hover:bg-surface-raised',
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

      <div className="flex flex-col gap-2">
        <Label htmlFor="library-name">Name</Label>
        <Input id="library-name" value={name} onChange={(e) => props.onNameChange(e.target.value)} required maxLength={100} className="h-11" />
      </div>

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
        {picking ? (
          <>
            <FolderPicker onChoose={addFolder} shares />
            <p className="text-sm text-muted-foreground">
              Media on a NAS or another computer?{' '}
              <Link to={serverPath(serverKey, '/settings/shares')} className="text-primary underline underline-offset-4">
                Add it as a network share
              </Link>
              , then pick its folders here.
            </p>
          </>
        ) : (
          <Button type="button" variant="outline" className="self-start" onClick={() => setPicking(true)}>
            Add another folder
          </Button>
        )}
      </div>
    </div>
  )
}
