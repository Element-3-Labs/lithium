import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { type FormEvent, useEffect, useState } from 'react'
import { toast } from 'sonner'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { useAdvanced } from '@/lib/session'

const blankExtra = { tvdb_api_key: '', tvdb_pin: '', omdb_api_key: '' }
const linkClass = 'text-primary underline underline-offset-4'

export default function Page() {
  useTitle('Posters and info · Lithium')
  const [settings, setSettings] = useState<Schemas['MetadataSettings'] | null>(null)
  const [key, setKey] = useState('')
  const [extra, setExtra] = useState(blankExtra)
  const [language, setLanguage] = useState('en-US')
  const [error, setError] = useState('')
  const [advanced] = useAdvanced()

  useEffect(() => {
    void unwrap(api().GET('/api/v1/settings/metadata')).then((s) => {
      setSettings(s)
      setLanguage(s.language)
    })
  }, [])

  async function save(body: Schemas['UpdateMetadataSettings']) {
    setError('')
    try {
      setSettings(await unwrap(api().PUT('/api/v1/settings/metadata', { body })))
      setKey('')
      setExtra(blankExtra)
      const added = Object.values(body).some((v) => typeof v === 'string' && v && v !== body.language)
      toast.success(added ? 'Saved. Lithium is fetching the new info now.' : 'Saved.')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const submit = (body: () => Schemas['UpdateMetadataSettings']) => (e: FormEvent) => {
    e.preventDefault()
    void save(body())
  }

  return (
    <ServerSettingsLayout title="Posters and info" description="Where Lithium gets artwork and descriptions. TV shows and music need nothing from you.">
      <form className="flex flex-col gap-4" onSubmit={submit(() => ({ tmdb_api_key: key.trim() }))}>
        <h3 className="font-semibold">Movies (TMDB)</h3>
        <p className="text-muted-foreground">
          {settings?.tmdb_api_key_set ? (
            'A key is saved. Paste a new one to replace it.'
          ) : (
            <>
              Movie posters need a free TMDB key.{' '}
              <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener" className={linkClass}>
                Get one from TMDB
              </a>
              , then paste it here.
            </>
          )}
        </p>
        <div className="flex gap-3">
          <Input
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-label="TMDB API key"
            placeholder={settings?.tmdb_api_key_set ? 'Saved key (hidden)' : 'Paste your key'}
            autoComplete="off"
            spellCheck={false}
            className="h-11"
          />
          <Button type="submit" className="h-11" disabled={!key.trim()}>
            Save key
          </Button>
        </div>
        {settings?.tmdb_api_key_set && (
          <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ tmdb_api_key: '' })}>
            Remove key
          </Button>
        )}
        <p className="text-sm text-muted-foreground">
          The key also brings age ratings for movies and shows. Kids profiles only see rated titles, so without a key they see no movies or shows unless you rate them by hand.
        </p>
      </form>
      <section aria-labelledby="extra-sources" className="mt-10 flex flex-col gap-8 border-t pt-10">
        <div>
          <h3 id="extra-sources" className="font-semibold">
            Extra sources <span className="font-normal text-muted-foreground">(optional)</span>
          </h3>
          <p className="mt-2 text-muted-foreground">Each adds more info to your movies and shows. Keys stay on this server and are never shown again.</p>
        </div>
        <form className="flex flex-col gap-3" onSubmit={submit(() => ({ omdb_api_key: extra.omdb_api_key.trim() }))}>
          <Label htmlFor="omdb-key">OMDb: IMDb, Rotten Tomatoes and Metacritic scores</Label>
          <p className="text-sm text-muted-foreground">
            {settings?.omdb_api_key_set ? (
              'A key is saved.'
            ) : (
              <>
                <a href="https://www.omdbapi.com/apikey.aspx" target="_blank" rel="noopener" className={linkClass}>
                  Get a key from OMDb
                </a>
                . The free key allows 1,000 titles a day; Lithium waits a day when it runs out.
              </>
            )}
          </p>
          <div className="flex gap-3">
            <Input
              id="omdb-key"
              value={extra.omdb_api_key}
              onChange={(e) => setExtra({ ...extra, omdb_api_key: e.target.value })}
              placeholder={settings?.omdb_api_key_set ? 'Saved key (hidden)' : 'Paste your key'}
              autoComplete="off"
              spellCheck={false}
              className="h-11"
            />
            <Button type="submit" variant="secondary" className="h-11" disabled={!extra.omdb_api_key.trim()}>
              Save
            </Button>
          </div>
          {settings?.omdb_api_key_set && (
            <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ omdb_api_key: '' })}>
              Remove key
            </Button>
          )}
        </form>
        <form
          className="flex flex-col gap-3"
          onSubmit={submit(() => ({ tvdb_api_key: extra.tvdb_api_key.trim() || undefined, tvdb_pin: extra.tvdb_pin.trim() || undefined }))}
        >
          <Label htmlFor="tvdb-key">TheTVDB: cast and age ratings for shows</Label>
          <p className="text-sm text-muted-foreground">
            {settings?.tvdb_api_key_set ? (
              `A key is saved${settings.tvdb_pin_set ? ', with your PIN' : ''}.`
            ) : (
              <>
                Needs a{' '}
                <a href="https://thetvdb.com/api-information" target="_blank" rel="noopener" className={linkClass}>
                  TVDB API key
                </a>{' '}
                and, for most keys, your TVDB subscriber PIN. TVDB has no audience scores.
              </>
            )}
          </p>
          <div className="flex flex-wrap gap-3">
            <Input
              id="tvdb-key"
              value={extra.tvdb_api_key}
              onChange={(e) => setExtra({ ...extra, tvdb_api_key: e.target.value })}
              placeholder={settings?.tvdb_api_key_set ? 'Saved key (hidden)' : 'API key'}
              autoComplete="off"
              spellCheck={false}
              className="h-11 min-w-0 flex-1"
            />
            <Input
              value={extra.tvdb_pin}
              onChange={(e) => setExtra({ ...extra, tvdb_pin: e.target.value })}
              aria-label="TVDB subscriber PIN"
              placeholder={settings?.tvdb_pin_set ? 'Saved PIN (hidden)' : 'PIN'}
              autoComplete="off"
              spellCheck={false}
              className="h-11 w-36"
            />
            <Button type="submit" variant="secondary" className="h-11" disabled={!extra.tvdb_api_key.trim() && !extra.tvdb_pin.trim()}>
              Save
            </Button>
          </div>
          {settings?.tvdb_api_key_set && (
            <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ tvdb_api_key: '', tvdb_pin: '' })}>
              Remove key and PIN
            </Button>
          )}
        </form>
      </section>
      {advanced && (
        <form className="mt-10 flex flex-col gap-3 border-t pt-10" onSubmit={submit(() => ({ language }))}>
          <Label htmlFor="metadata-language">Language for movie info</Label>
          <div className="flex gap-3">
            <Input
              id="metadata-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              required
              pattern="[a-z]{2}(-[A-Z]{2})?"
              title="Like en or en-US"
              className="h-11 w-40"
            />
            <Button type="submit" variant="secondary" className="h-11">
              Save
            </Button>
          </div>
        </form>
      )}
      {error && (
        <p className="mt-4 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </ServerSettingsLayout>
  )
}
