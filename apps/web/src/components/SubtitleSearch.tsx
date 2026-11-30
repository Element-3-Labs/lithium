import type { Schemas } from '@lithium/api-client'
import { languageName, plural, PREFERRED_LANGUAGES, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { activeKey, api, entry } from '@/lib/servers'

type Found = Schemas['Found']

const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ code, name: languageName(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name))

/** Finds subtitles for a file on OpenSubtitles and downloads one to the file's server (`server`, default: the active one). */
export default function SubtitleSearch({
  server = activeKey() ?? undefined,
  fileId,
  open,
  onOpenChange,
  onAdded,
}: {
  server?: string
  fileId: number
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded?: (language: string) => void
}) {
  const [language, setLanguage] = useState('eng')
  const [results, setResults] = useState<Found[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function search(lang: string) {
    setResults(null)
    setError('')
    try {
      setResults(await unwrap(api(server).GET('/api/v1/files/{id}/subtitles/search', { params: { path: { id: fileId }, query: { language: lang } } })))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  useEffect(() => {
    if (!open) return
    const user = entry(server)?.user
    const lang = user?.subtitle_language || user?.audio_language || 'eng'
    setLanguage(lang)
    void search(lang)
  }, [open])

  async function use(found: Found) {
    setBusy(true)
    try {
      await unwrap(
        api(server).POST('/api/v1/files/{id}/subtitles', {
          params: { path: { id: fileId } },
          body: { provider_file_id: found.provider_file_id, language: found.language, release: found.release, forced: found.forced, hearing_impaired: found.hearing_impaired },
        }),
      )
      toast.success(`${languageName(found.language) ?? found.language} subtitles added.`)
      onOpenChange(false)
      onAdded?.(found.language)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto p-8 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Find subtitles</DialogTitle>
          <DialogDescription>From OpenSubtitles. They're kept on the server, and your media folders aren't changed.</DialogDescription>
        </DialogHeader>
        <form
          className="flex gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void search(language)
          }}
        >
          <select
            value={language}
            aria-label="Language"
            className="h-11 flex-1 rounded-md border bg-transparent px-3 text-base md:text-sm"
            onChange={(event) => {
              setLanguage(event.target.value)
              void search(event.target.value)
            }}
          >
            {languageChoices.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
          <Button type="submit" variant="secondary" className="h-11">
            Search again
          </Button>
        </form>
        {error ? (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        ) : !results ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            {[1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-14 rounded-md" />
            ))}
          </div>
        ) : !results.length ? (
          <p className="text-muted-foreground">None found in {languageName(language) ?? language}.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {results.slice(0, 30).map((r) => (
              <li key={r.provider_file_id} className="flex items-center gap-4 rounded-md px-3 py-2 odd:bg-background">
                <span className="min-w-0 flex-1">
                  <span className="block break-all text-sm">{r.release || 'Untitled'}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.exact && <span className="text-success">Made for this file · </span>}
                    {plural(r.downloads, 'download')}
                    {r.hearing_impaired && ' · for the hard of hearing'}
                    {r.forced && ' · foreign parts only'}
                  </span>
                </span>
                <Button size="sm" variant={r.exact ? 'default' : 'secondary'} disabled={busy} onClick={() => void use(r)}>
                  Use
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
