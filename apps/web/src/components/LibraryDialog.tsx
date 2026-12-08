import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import ArtworkFields from '@/components/ArtworkFields'
import LibraryFields from '@/components/LibraryFields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { KIND_ICONS, LIBRARY_ICONS } from '@/lib/libraryIcons'
import { cn } from '@/lib/utils'
import { Link } from '@/lib/nav'
import { serverPath, useServerKey } from '@/lib/serverPaths'
import { useAdvanced } from '@/lib/session'
import Choice from '@/components/Choice'
import LanguageChecks from '@/components/LanguageChecks'

type Library = Schemas['Library']

function initial(library: Library | undefined) {
  const kind = library?.kind ?? 'movies'
  return {
    kind,
    source: library?.source ?? ('folders' as Schemas['LibrarySource']),
    catalogLists: library?.catalog_lists ?? true,
    catalogRss: library?.catalog_rss ?? true,
    /** Streaming: the indexers searched; null: every enabled one. */
    onlyIndexers: (library?.indexer_ids ?? null) as number[] | null,
    languages: library?.languages ?? ([] as string[]),
    /** The admin read the streaming notice (each new streaming library). */
    noticeRead: false,
    name: library?.name ?? 'Movies',
    folders: [...(library?.folders ?? [])],
    storage: library?.artwork_storage ?? ('cache' as Schemas['ArtworkStorage']),
    quality: library ? (library.artwork_quality ?? null) : (85 as number | null),
    writeNfo: library?.write_nfo ?? false,
    qualityProfile: library?.quality_profile_id ?? null,
    // Both on for new libraries; an existing one keeps its choice.
    replaceUpgrades: library?.replace_upgrades ?? true,
    allowDownloads: library?.allow_downloads ?? true,
    /** Advanced: minutes between optional change checks; '' for none (the default). */
    checkEvery: library?.check_every_minutes ? String(library.check_every_minutes) : '',
    /** The icon chosen; null: the kind's. */
    icon: library?.icon ?? null,
  }
}

/** Add a library, or edit one (name, folders, artwork and info). */
export default function LibraryDialog({
  library,
  open,
  onOpenChange,
  onSaved,
}: {
  library?: Library
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: (library: Library) => void
}) {
  const serverKey = useServerKey()
  const [form, setForm] = useState(() => initial(library))
  const [advanced] = useAdvanced()
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const [serverTemplate, setServerTemplate] = useState('')
  const [qualityProfiles, setQualityProfiles] = useState<Schemas['QualityProfile'][]>([])
  /** An indexer is enabled: a streaming library can be made. */
  const [canStream, setCanStream] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  /** Writing into the owner's folders needs a yes first. */
  const [confirming, setConfirming] = useState(false)
  const confirmBox = useRef<HTMLDivElement>(null)

  // Reset while rendering, so the fields mount with this opening's values (the edit dialog mounts open).
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setForm(initial(library))
      setError('')
      setConfirming(false)
    }
  }

  const [indexers, setIndexers] = useState<Schemas['Indexer'][]>([])
  useEffect(() => {
    if (!open) return
    void unwrap(api().GET('/api/v1/indexers')).then(
      (list) => {
        setIndexers(list)
        setCanStream(list.some((i) => i.enabled))
      },
      () => setCanStream(false),
    )
  }, [open, library])

  const editedId = library?.id
  const editedKind = library?.kind
  useEffect(() => {
    if (!open || editedId === undefined) return
    const kind = editedKind
    void unwrap(api().GET('/api/v1/quality-profiles')).then(setQualityProfiles)
    void unwrap(api().GET('/api/v1/settings/downloads')).then((s) => {
      const server = kind === 'movies' ? s.movie_template : s.episode_template
      setServerTemplate(server)
    })
  }, [open, editedId, editedKind])

  useEffect(() => {
    if (!confirming) return
    confirmBox.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    confirmBox.current?.querySelector('button')?.focus()
  }, [confirming])

  const { kind, storage, writeNfo } = form
  const addsFiles = !!library && ((storage === 'media' && library.artwork_storage !== 'media') || (writeNfo && !library.write_nfo))
  const removesFiles = !!library && form.replaceUpgrades && !library.replace_upgrades
  const streaming = form.source === 'indexers'
  // Radio libraries hold stations, added on their page: no folders either.
  const radio = kind === 'radio'
  const noFolders = streaming || radio
  // Streaming libraries have no folders: no downloads into them, no files written next to media.
  const downloads = (kind === 'movies' || kind === 'shows') && !streaming

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!noFolders && !form.folders.length) {
      setError('Choose at least one folder.')
      return
    }
    if ((addsFiles || removesFiles) && !confirming) {
      setConfirming(true)
      return
    }
    setConfirming(false)
    setSaving(true)
    setError('')
    try {
      const catalog = { catalog_lists: form.catalogLists, catalog_rss: form.catalogRss, indexer_ids: form.onlyIndexers, languages: form.languages }
      const saved = library && radio
        ? await unwrap(api().PATCH('/api/v1/libraries/{id}', { params: { path: { id: library.id } }, body: { name: form.name, icon: form.icon } }))
        : library && streaming
        ? await unwrap(
            api().PATCH('/api/v1/libraries/{id}', {
              params: { path: { id: library.id } },
              body: { name: form.name, quality_profile_id: form.qualityProfile ?? undefined, ...catalog },
            }),
          )
        : library
        ? await unwrap(
            api().PATCH('/api/v1/libraries/{id}', {
              params: { path: { id: library.id } },
              body: {
                name: form.name,
                folders: form.folders,
                artwork_storage: form.storage,
                artwork_quality: form.quality,
                write_nfo: form.writeNfo,
                quality_profile_id: form.qualityProfile ?? undefined,
                replace_upgrades: form.replaceUpgrades,
                allow_downloads: form.allowDownloads,
                icon: form.icon,
                ...(advanced ? { check_every_minutes: form.checkEvery ? Number(form.checkEvery) : null } : {}),
                // Libraries use the server's naming: saving clears naming a library had of its own.
                ...(downloads ? (kind === 'movies' ? { movie_template: null } : { episode_template: null }) : {}),
              },
            }),
          )
        : await unwrap(
            api().POST('/api/v1/libraries', {
              body: streaming
                ? { name: form.name, kind: form.kind, source: 'indexers', icon: form.icon, ...catalog }
                : { name: form.name, kind: form.kind, folders: radio ? [] : form.folders, icon: form.icon },
            }),
          )
      onSaved?.(saved)
      onOpenChange(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{library ? `Edit ${library.name}` : 'Add a library'}</DialogTitle>
          <DialogDescription>{library ? 'Change its name or the folders it reads.' : 'Pick what kind of media it holds and where it comes from.'}</DialogDescription>
        </DialogHeader>
        <form id="library-form" className="py-2" onSubmit={(e) => void save(e)}>
          <LibraryFields
            kind={form.kind}
            onKindChange={(kind) => set({ kind })}
            name={form.name}
            onNameChange={(name) => set({ name })}
            folders={form.folders}
            onFoldersChange={(folders) => set({ folders })}
            kindLocked={!!library}
            source={form.source}
            onSourceChange={(source) => set({ source })}
            canStream={canStream}
          />
          <IconPicker kind={form.kind} icon={form.icon} onChange={(icon) => set({ icon })} />
          {streaming && (
            <fieldset className="mt-6 flex flex-col gap-4 border-t pt-6">
              <legend className="sr-only">Titles</legend>
              <h3 className="font-semibold" aria-hidden="true">
                Titles
              </h3>
              <p className="text-sm text-muted-foreground">
                A title shows up once one of your indexers has a release your quality profile accepts. Nothing is downloaded until someone plays it.
              </p>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={form.catalogLists} onChange={(e) => set({ catalogLists: e.target.checked })} className="mt-1 size-4 accent-[var(--primary)]" />
                <span>
                  Popular, trending and upcoming titles
                  <span className="block text-sm text-muted-foreground">Taken from the movie and TV databases every day.</span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={form.catalogRss} onChange={(e) => set({ catalogRss: e.target.checked })} className="mt-1 size-4 accent-[var(--primary)]" />
                <span>
                  Titles new on your indexers
                  <span className="block text-sm text-muted-foreground">Releases on their feeds add the movie or show they’re for.</span>
                </span>
              </label>
              <fieldset className="flex flex-col gap-3">
                <legend className="mb-1 font-medium">Indexers</legend>
                <label className="flex cursor-pointer items-center gap-3">
                  <input type="radio" name="library-indexers" checked={form.onlyIndexers === null} onChange={() => set({ onlyIndexers: null })} className="size-4 accent-[var(--primary)]" />
                  <span>
                    All indexers
                    <span className="block text-sm text-muted-foreground">Those that allow streaming, including the ones you add later.</span>
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-3">
                  <input
                    type="radio"
                    name="library-indexers"
                    checked={form.onlyIndexers !== null}
                    onChange={() => set({ onlyIndexers: indexers.filter((i) => i.enabled && i.allow_streaming).map((i) => i.id) })}
                    className="size-4 accent-[var(--primary)]"
                  />
                  Only these
                </label>
                {form.onlyIndexers !== null && (
                  <div className="ml-7 flex flex-col gap-2">
                    {indexers.map((i) => (
                      <label key={i.id} className="flex cursor-pointer items-center gap-3 text-sm">
                        <input
                          type="checkbox"
                          checked={form.onlyIndexers?.includes(i.id) ?? false}
                          disabled={!i.allow_streaming && !form.onlyIndexers?.includes(i.id)}
                          onChange={(e) =>
                            set({ onlyIndexers: e.target.checked ? [...(form.onlyIndexers ?? []), i.id] : (form.onlyIndexers ?? []).filter((id) => id !== i.id) })
                          }
                          className="size-4 accent-[var(--primary)]"
                        />
                        {i.name}
                        <span className="text-muted-foreground">
                          {i.kind === 'cardigann' ? 'Site' : 'Feed'}
                          {i.enabled ? '' : ' (off)'}
                          {i.allow_streaming ? '' : ' (doesn’t allow streaming)'}
                        </span>
                      </label>
                    ))}
                    {!form.onlyIndexers?.some((id) => indexers.some((i) => i.id === id && i.enabled && i.allow_streaming)) && (
                      <p className="text-sm text-warning" role="status">
                        This library has no indexer to search: its titles wait until you choose one.
                      </p>
                    )}
                  </div>
                )}
              </fieldset>
              <LanguageChecks
                legend={<>Languages offered <span className="font-normal text-muted-foreground">(none checked offers any; each person picks among them)</span></>}
                value={form.languages}
                onChange={(languages) => set({ languages })}
              />
              {library && qualityProfiles.length > 0 && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="library-quality">Release rules</Label>
                  <Choice
                    id="library-quality"
                    value={String(form.qualityProfile ?? '')}
                    onChange={(v) => set({ qualityProfile: Number(v) })}
                    options={qualityProfiles.map((p) => ({ value: String(p.id), label: p.name }))}
                  />
                </div>
              )}
              {!library && (
                <div className="flex flex-col gap-3 rounded-lg border border-warning/60 bg-surface-raised p-5">
                  <p className="font-medium">Streams come from the indexers you added</p>
                  <p className="text-sm text-muted-foreground">
                    Lithium ships no indexer or tracker and doesn’t know what yours offer. You’re responsible for what is streamed from them and for respecting the law where you live and your indexers’ rules.
                  </p>
                  <label className="flex cursor-pointer items-center gap-3 text-sm">
                    <input type="checkbox" checked={form.noticeRead} onChange={(e) => set({ noticeRead: e.target.checked })} className="size-4 accent-[var(--primary)]" />
                    I understand
                  </label>
                </div>
              )}
            </fieldset>
          )}
          {library && !noFolders && (
            <label className="mt-6 flex cursor-pointer items-start gap-3 border-t pt-6">
              <input type="checkbox" checked={form.allowDownloads} onChange={(e) => set({ allowDownloads: e.target.checked })} className="mt-1 size-4 accent-[var(--primary)]" />
              <span>
                Allow people to download media
                <span className="block text-sm text-muted-foreground">People who can see this library may save its files to their device, when downloads are on for the server and for them.</span>
              </span>
            </label>
          )}
          {library && downloads && (
            <fieldset className="mt-6 flex flex-col gap-4 border-t pt-6">
              <legend className="sr-only">Downloads</legend>
              <h3 className="font-semibold" aria-hidden="true">
                Downloads
              </h3>
              {qualityProfiles.length > 0 && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="library-quality">Release rules for new downloads</Label>
                  <Choice
                    id="library-quality"
                    value={String(form.qualityProfile ?? '')}
                    onChange={(v) => set({ qualityProfile: Number(v) })}
                    options={qualityProfiles.map((p) => ({ value: String(p.id), label: p.name }))}
                  />
                </div>
              )}
              <p className="text-sm text-muted-foreground">
                Downloads are named with the server’s naming
                {serverTemplate && (
                  <>
                    : <span className="font-mono">{serverTemplate}</span>
                  </>
                )}
                .{' '}
                <Link to={serverPath(serverKey, '/settings/downloads')} className="underline underline-offset-4">
                  Change it
                </Link>
              </p>
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={form.replaceUpgrades} onChange={(e) => set({ replaceUpgrades: e.target.checked })} className="mt-1 size-4 accent-[var(--primary)]" />
                <span>
                  Remove the older version after an upgrade
                  <span className="block text-sm text-muted-foreground">Only versions Lithium downloaded itself, and only if nobody changed them. Your own files are always kept.</span>
                </span>
              </label>
            </fieldset>
          )}
          {library && advanced && !noFolders && (
            <div className="mt-6 flex flex-col gap-2">
              <Label htmlFor="library-check-every">Also check for changes</Label>
              <Choice
                id="library-check-every"
                value={form.checkEvery}
                onChange={(checkEvery) => set({ checkEvery })}
                options={[
                  { value: '', label: 'Only when something changes (recommended)' },
                  { value: '15', label: 'Every 15 minutes' },
                  { value: '60', label: 'Every hour' },
                  { value: '360', label: 'Every 6 hours' },
                  { value: '1440', label: 'Every day' },
                ]}
              />
              <p className="text-sm text-muted-foreground">
                Lithium updates this library when files change, a download finishes, you press Scan now, or another app calls its webhook. Choose a check only for a network share whose NAS doesn’t report changes made on it.
              </p>
            </div>
          )}
          {library && !noFolders && (
            <ArtworkFields
              storage={form.storage}
              onStorageChange={(storage) => set({ storage })}
              quality={form.quality}
              onQualityChange={(quality) => set({ quality })}
              writeNfo={form.writeNfo}
              onWriteNfoChange={(writeNfo) => set({ writeNfo })}
              className="mt-6"
            />
          )}
        </form>
        {confirming && (
          <div ref={confirmBox} className="flex flex-col gap-3 rounded-lg border border-warning/60 bg-surface-raised p-5" role="alert">
            <p className="font-medium">{addsFiles ? 'Lithium will add files to these folders.' : 'Lithium will remove older versions it downloaded.'}</p>
            <p className="text-sm text-muted-foreground">
              {addsFiles && `${[storage === 'media' ? 'Artwork such as poster.jpg and fanart.jpg' : '', writeNfo ? '.nfo files' : ''].filter(Boolean).join(' and ')}, only where none exists. `}
              {removesFiles && 'When a better version of a movie or episode arrives, the older one Lithium downloaded is deleted. '}
              Lithium never changes or removes files it didn’t add, or files you edited.
            </p>
            <div className="flex gap-2">
              <Button type="submit" form="library-form">
                {addsFiles ? 'Yes, add files' : 'Yes, remove older versions'}
              </Button>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                Not now
              </Button>
            </div>
          </div>
        )}
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="library-form" disabled={saving || (streaming && !library && !form.noticeRead)}>
            {library ? 'Save' : 'Add library'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The library's icon: Automatic (its kind's) or one of the set. */
function IconPicker({ kind, icon, onChange }: { kind: Library['kind']; icon: string | null; onChange: (icon: string | null) => void }) {
  const Automatic = KIND_ICONS[kind]
  const choices = [{ name: null, label: 'Automatic', Icon: Automatic }, ...LIBRARY_ICONS]
  return (
    <fieldset className="mt-6 flex flex-col gap-3 border-t pt-6">
      <legend className="sr-only">Icon</legend>
      <h3 className="font-semibold" aria-hidden="true">
        Icon
      </h3>
      <div role="radiogroup" aria-label="Icon" className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-2">
        {choices.map(({ name, label, Icon }) => {
          const chosen = icon === name
          return (
            <button
              key={name ?? 'automatic'}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={name ? label : `Automatic (${label.toLowerCase()} for the kind)`}
              title={label}
              onClick={() => onChange(name)}
              className={cn(
                name ? 'grid size-11' : 'col-span-2 flex h-11 gap-1.5 text-xs font-medium',
                'place-items-center items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] focus-visible:outline-solid',
                chosen && 'bg-primary/15 text-primary ring-1 ring-primary',
              )}
            >
              <Icon className="size-5" aria-hidden />
              {!name && <span aria-hidden>Auto</span>}
            </button>
          )
        })}
      </div>
      <p className="text-sm text-muted-foreground">Automatic uses the icon of the library’s kind.</p>
    </fieldset>
  )
}
