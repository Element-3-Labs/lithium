import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { ImageUp, Radio, Search } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import MixForm from '@/components/radio/MixForm'
import { ServerImg } from '@/lib/image'
import { isSquare, splitGenres } from '@/lib/radio'
import { api } from '@/lib/servers'

type Item = Schemas['Item']
type Found = Schemas['DirectoryStation']

/**
 * Adds stations to a radio library (searching the station directory, or entered by hand) or makes
 * a radio of music (`tab` "radio"), or edits a station (`station`) or a radio (`mix`). `stations`
 * are the library's, to mark the results already added.
 */
export default function StationDialog({
  server,
  library,
  stations,
  station,
  mix,
  tab: firstTab = 'search',
  open,
  onOpenChange,
  onSaved,
}: {
  server: string
  library: number
  stations: Item[]
  station?: Item | null
  mix?: Item | null
  tab?: 'search' | 'hand' | 'radio'
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (station: Item) => void
}) {
  const [tab, setTab] = useState<string>(firstTab)
  const [query, setQuery] = useState('')
  const [country, setCountry] = useState('')
  const [results, setResults] = useState<Found[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [adding, setAdding] = useState<string | null>(null)
  const [added, setAdded] = useState<string[]>([])
  const [form, setForm] = useState(() => ({
    name: station?.title ?? '',
    url: station?.stream_url ?? '',
    logo: '',
    homepage: station?.homepage ?? '',
    country: station?.country ?? '',
    genres: station?.genres.join(', ') ?? '',
  }))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  /** A logo picked on this device, sent once the station is saved. */
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const logoInput = useRef<HTMLInputElement>(null)
  useEffect(() => () => void (logoPreview && URL.revokeObjectURL(logoPreview)), [logoPreview])

  async function pickLogo(file: File | undefined) {
    if (logoInput.current) logoInput.current.value = ''
    if (!file) return
    setError('')
    try {
      const picture = await createImageBitmap(file)
      const { width, height } = picture
      picture.close()
      if (!isSquare(width, height)) return setError(`The logo must be square: this one is ${width} × ${height} pixels`)
    } catch {
      return setError('The logo must be a JPEG, PNG or WebP image')
    }
    setLogoFile(file)
    setLogoPreview(URL.createObjectURL(file))
    setForm((now) => ({ ...now, logo: '' }))
  }

  /** Sends the picked logo for `saved`; the station with its new logo. */
  async function uploadLogo(saved: Item, file: File) {
    return unwrap(
      api(server).PUT('/api/v1/stations/{id}/logo', {
        params: { path: { id: saved.id } },
        body: file as unknown as number[],
        bodySerializer: (body: unknown) => body as BodyInit,
        headers: { 'Content-Type': file.type },
      }),
    )
  }
  const isAdded = (found: Found) => added.includes(found.directory_id) || stations.some((s) => s.directory_id === found.directory_id || s.stream_url === found.url)

  async function search(event: FormEvent) {
    event.preventDefault()
    setSearching(true)
    setError('')
    try {
      const code = country.trim().toUpperCase()
      setResults(await unwrap(api(server).GET('/api/v1/radio/search', { params: { query: { q: query.trim(), country: code || undefined } } })))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSearching(false)
    }
  }

  async function add(found: Found) {
    setAdding(found.directory_id)
    setError('')
    try {
      const saved = await unwrap(api(server).POST('/api/v1/libraries/{id}/stations', { params: { path: { id: library } }, body: { directory_id: found.directory_id } }))
      setAdded((list) => [...list, found.directory_id])
      onSaved(saved)
    } catch (e) {
      setError(`${found.name}: ${(e as Error).message}`)
    } finally {
      setAdding(null)
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    const body = { name: form.name, homepage: form.homepage, country: form.country, genres: splitGenres(form.genres), ...(form.logo.trim() && { logo_url: form.logo.trim() }) }
    try {
      const saved = station
        ? await unwrap(
            api(server).PATCH('/api/v1/stations/{id}', {
              params: { path: { id: station.id } },
              // The stream is checked again only when it changed.
              body: { ...body, ...(form.url.trim() !== station.stream_url && { url: form.url.trim() }) },
            }),
          )
        : await unwrap(api(server).POST('/api/v1/libraries/{id}/stations', { params: { path: { id: library } }, body: { ...body, url: form.url.trim() } }))
      let shown = saved
      if (logoFile)
        try {
          shown = await uploadLogo(saved, logoFile)
        } catch (e) {
          toast.error(`${saved.title} is saved, but its logo isn’t: ${(e as Error).message}`)
        }
      onSaved(shown)
      onOpenChange(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  function madeRadio(saved: Item) {
    onSaved(saved)
    onOpenChange(false)
  }

  const byHand = (
    <form className="flex flex-col gap-4" onSubmit={(e) => void save(e)}>
      <div className="flex flex-col gap-2">
        <Label htmlFor="station-name">Name</Label>
        <Input id="station-name" data-arrival value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={200} className="h-11" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="station-url">Stream address</Label>
        <Input id="station-url" type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} required placeholder="https://… (the stream, or a .pls or .m3u file)" className="h-11" />
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium">Logo (optional)</legend>
        <div className="flex items-center gap-4">
          <span className="grid size-16 flex-none place-items-center overflow-hidden rounded-lg bg-surface-raised text-muted-foreground">
            {logoPreview ? (
              <img src={logoPreview} alt="The logo to upload" className="size-full object-contain" />
            ) : station?.poster_url && !form.logo ? (
              <ServerImg server={server} src={station.poster_url} width={64} alt="The station’s logo" className="size-full object-contain" />
            ) : (
              <Radio className="size-6" aria-hidden />
            )}
          </span>
          <input ref={logoInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void pickLogo(e.target.files?.[0])} />
          <div className="flex flex-col gap-1">
            <Button type="button" variant="secondary" className="self-start" onClick={() => logoInput.current?.click()}>
              <ImageUp /> {logoFile || station?.poster_url ? 'Upload another logo…' : 'Upload a logo…'}
            </Button>
            <span className="text-sm text-muted-foreground">{logoFile ? logoFile.name : 'Square, JPEG, PNG or WebP.'}</span>
          </div>
        </div>
        <Label htmlFor="station-logo" className="font-normal text-muted-foreground">
          Or its address
        </Label>
        <Input
          id="station-logo"
          type="url"
          value={form.logo}
          onChange={(e) => {
            setForm({ ...form, logo: e.target.value })
            if (e.target.value) (setLogoFile(null), setLogoPreview(null))
          }}
          placeholder={station?.poster_url ? 'Leave empty to keep the logo' : 'https://…/logo.png'}
          className="h-11"
        />
      </fieldset>
      <div className="flex flex-col gap-2">
        <Label htmlFor="station-homepage">Website (optional)</Label>
        <Input id="station-homepage" type="url" value={form.homepage} onChange={(e) => setForm({ ...form, homepage: e.target.value })} className="h-11" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="station-country">Country (optional)</Label>
        <Input id="station-country" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} maxLength={60} placeholder="Switzerland" autoComplete="country-name" className="h-11" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="station-genres">Genres (optional)</Label>
        <Input id="station-genres" value={form.genres} onChange={(e) => setForm({ ...form, genres: e.target.value })} placeholder="jazz, news" className="h-11" />
      </div>
      <Button type="submit" className="self-start" disabled={saving}>
        {saving ? 'Checking the stream…' : station ? 'Save' : 'Add station'}
      </Button>
    </form>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">{station ? `Edit ${station.title}` : mix ? `Edit ${mix.title}` : 'Add stations'}</DialogTitle>
          <DialogDescription>
            {station ? 'Its name, stream, logo, country and details.' : mix ? 'Its name, the music it plays, and how familiar.' : 'Find stations in the station directory, enter one by its address, or make an endless radio of your music.'}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {station ? (
          byHand
        ) : mix ? (
          <MixForm server={server} library={library} mix={mix} onSaved={madeRadio} />
        ) : (
          <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-5">
            <TabsList>
              <TabsTrigger value="search">Search</TabsTrigger>
              <TabsTrigger value="hand">Enter it yourself</TabsTrigger>
              <TabsTrigger value="radio">Make a radio</TabsTrigger>
            </TabsList>
            <TabsContent value="search" className="flex flex-col gap-4">
              <form className="flex flex-wrap gap-3" onSubmit={(e) => void search(e)}>
                <label className="relative min-w-48 flex-1">
                  <span className="sr-only">Station name</span>
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input data-arrival type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Station name" className="h-11 pl-10" />
                </label>
                <label className="w-28">
                  <span className="sr-only">Country code</span>
                  <Input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Country (FR)" maxLength={2} className="h-11 uppercase" />
                </label>
                <Button type="submit" size="lg" className="h-11" disabled={searching}>
                  {searching ? 'Searching…' : 'Search'}
                </Button>
              </form>
              {results && !results.length && <p className="text-sm text-muted-foreground">No station matches.</p>}
              {results && results.length > 0 && (
                <ul className="flex flex-col gap-1" aria-label="Stations found">
                  {results.map((found) => {
                    const done = isAdded(found)
                    return (
                      <li key={found.directory_id} className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-foreground/5">
                        <span className="grid size-10 flex-none place-items-center overflow-hidden rounded-md bg-surface-raised text-muted-foreground">
                          {found.logo_url ? <img src={found.logo_url} alt="" className="size-full object-contain" loading="lazy" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} /> : <Radio className="size-5" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{found.name}</span>
                          <span className="block truncate text-sm text-muted-foreground">
                            {[found.country, found.codec, found.bitrate && `${found.bitrate} kbit/s`, ...found.genres.slice(0, 2)].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <Button size="sm" variant={done ? 'ghost' : 'secondary'} disabled={done || adding === found.directory_id} onClick={() => void add(found)} aria-label={done ? `${found.name} added` : `Add ${found.name}`}>
                          {done ? 'Added' : adding === found.directory_id ? 'Adding…' : 'Add'}
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </TabsContent>
            <TabsContent value="hand">{byHand}</TabsContent>
            <TabsContent value="radio">
              <MixForm server={server} library={library} onSaved={madeRadio} />
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  )
}
