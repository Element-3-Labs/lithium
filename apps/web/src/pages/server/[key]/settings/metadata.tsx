import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { AudioLines, Clapperboard, Film, Languages, Star, Tv } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import SecretField from '@/components/SecretField'
import SaveButton from '@/components/SaveButton'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { type Saving, useSaving } from '@/hooks/useSaving'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { omdbProgress } from '@/lib/omdbProgress'

const blankExtra = { tvdb_api_key: '', tvdb_pin: '', omdb_api_key: '', lastfm_api_key: '', lastfm_api_secret: '', trakt_client_id: '', trakt_client_secret: '', simkl_client_id: '' }
const linkClass = 'text-primary underline underline-offset-4'

export default function Page() {
  useTitle('Posters and info · Lithium')
  const [settings, setSettings] = useState<Schemas['MetadataSettings'] | null>(null)
  const [key, setKey] = useState('')
  const [extra, setExtra] = useState(blankExtra)
  const [language, setLanguage] = useState('en-US')
  const [error, setError] = useState('')

  useEffect(() => {
    void unwrap(api().GET('/api/v1/settings/metadata')).then((s) => {
      setSettings(s)
      setLanguage(s.language)
    })
  }, [])

  const tmdbSaving = useSaving()
  const omdbSaving = useSaving()
  const tvdbSaving = useSaving()
  const lastfmSaving = useSaving()
  const traktSaving = useSaving()
  const simklSaving = useSaving()
  const languageSaving = useSaving()

  async function save(body: Schemas['UpdateMetadataSettings'], saving?: Saving) {
    setError('')
    try {
      const request = unwrap(api().PUT('/api/v1/settings/metadata', { body }))
      setSettings(await (saving?.track(request) ?? request))
      setKey('')
      setExtra(blankExtra)
      const added = Object.values(body).some((v) => typeof v === 'string' && v && v !== body.language)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const submit = (saving: Saving, body: () => Schemas['UpdateMetadataSettings']) => (e: FormEvent) => {
    e.preventDefault()
    void save(body(), saving)
  }

  return (
    <ServerSettingsLayout title="Posters and info" description="Where Lithium gets artwork and descriptions. TV shows and music need nothing from you." cards>
      <CardGrid>
      <SettingsSection icon={Film} title="Movies (TMDB)" status={!settings ? 'Loading…' : settings.tmdb_api_key_set ? 'Key saved' : 'No key: movies have no posters'} warning={!!settings && !settings.tmdb_api_key_set} defaultOpen={settings ? !settings.tmdb_api_key_set : false}>
      <form className="flex flex-col gap-4" onSubmit={submit(tmdbSaving, () => ({ tmdb_api_key: key.trim() }))}>
        <p className="text-muted-foreground">
          {settings?.tmdb_api_key_set ? (
            'Movie posters and info come with your TMDB key.'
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
          <SecretField value={key} onChange={setKey} saved={!!settings?.tmdb_api_key_set} what="TMDB API key" placeholder="Paste your key" className="flex-1" />
          <SaveButton state={tmdbSaving.state} className="h-11" disabled={!key.trim()}>Save key</SaveButton>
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
      </SettingsSection>
      <SettingsSection icon={Star} title="Scores (OMDb)" status={settings?.omdb_api_key_set ? 'Key saved' : 'Optional'} description="IMDb, Rotten Tomatoes and Metacritic scores for movies and shows. The key stays on this server and is never shown again.">
        <form className="flex flex-col gap-3" onSubmit={submit(omdbSaving, () => ({ omdb_api_key: extra.omdb_api_key.trim() }))}>
          <Label htmlFor="omdb-key">OMDb API key</Label>
          <p className="text-sm text-muted-foreground">
            {settings?.omdb_api_key_set ? (
              omdbProgress(settings)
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
            <SecretField
              id="omdb-key"
              value={extra.omdb_api_key}
              onChange={(omdb_api_key) => setExtra({ ...extra, omdb_api_key })}
              saved={!!settings?.omdb_api_key_set}
              what="OMDb API key"
              placeholder="Paste your key"
              className="flex-1"
            />
            <SaveButton state={omdbSaving.state} variant="secondary" className="h-11" disabled={!extra.omdb_api_key.trim()} />
          </div>
          {settings?.omdb_api_key_set && (
            <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ omdb_api_key: '' })}>
              Remove key
            </Button>
          )}
        </form>
      </SettingsSection>
      <SettingsSection icon={Tv} title="Shows (TheTVDB)" status={settings?.tvdb_api_key_set ? 'Key saved' : 'Optional'} description="Cast and age ratings for shows. The key stays on this server and is never shown again.">
        <form
          className="flex flex-col gap-3"
          onSubmit={submit(tvdbSaving, () => ({ tvdb_api_key: extra.tvdb_api_key.trim() || undefined, tvdb_pin: extra.tvdb_pin.trim() || undefined }))}
        >
          <Label htmlFor="tvdb-key">TVDB API key and PIN</Label>
          <p className="text-sm text-muted-foreground">
            {settings?.tvdb_api_key_set ? (
              'The API key and, for most keys, your subscriber PIN.'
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
            <SecretField
              id="tvdb-key"
              value={extra.tvdb_api_key}
              onChange={(tvdb_api_key) => setExtra({ ...extra, tvdb_api_key })}
              saved={!!settings?.tvdb_api_key_set}
              what="TVDB API key"
              placeholder="API key"
              className="min-w-48 flex-1"
            />
            <SecretField
              value={extra.tvdb_pin}
              onChange={(tvdb_pin) => setExtra({ ...extra, tvdb_pin })}
              saved={!!settings?.tvdb_pin_set}
              what="TVDB subscriber PIN"
              placeholder="PIN"
              className="w-56"
            />
            <SaveButton state={tvdbSaving.state} variant="secondary" className="h-11" disabled={!extra.tvdb_api_key.trim() && !extra.tvdb_pin.trim()} />
          </div>
          {settings?.tvdb_api_key_set && (
            <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ tvdb_api_key: '', tvdb_pin: '' })}>
              Remove key and PIN
            </Button>
          )}
        </form>
      </SettingsSection>
      <SettingsSection
        icon={AudioLines}
        title="Listening history (Last.fm)"
        status={settings?.lastfm_api_key_set ? 'Key saved' : 'Optional'}
        description="Lets people send what they play to their Last.fm account. ListenBrainz needs nothing here. The key stays on this server and is never shown again."
      >
        <form
          className="flex flex-col gap-3"
          onSubmit={submit(lastfmSaving, () => ({ lastfm_api_key: extra.lastfm_api_key.trim() || undefined, lastfm_api_secret: extra.lastfm_api_secret.trim() || undefined }))}
        >
          <Label htmlFor="lastfm-key">Last.fm API key and shared secret</Label>
          <p className="text-sm text-muted-foreground">
            <a href="https://www.last.fm/api/account/create" target="_blank" rel="noopener" className={linkClass}>
              Make a Last.fm API account
            </a>
            , then paste its API key and shared secret. A new key asks everyone who linked Last.fm to link it again.
          </p>
          <div className="flex flex-wrap gap-3">
            <SecretField
              id="lastfm-key"
              value={extra.lastfm_api_key}
              onChange={(lastfm_api_key) => setExtra({ ...extra, lastfm_api_key })}
              saved={!!settings?.lastfm_api_key_set}
              what="Last.fm API key"
              placeholder="API key"
              className="min-w-48 flex-1"
            />
            <SecretField
              value={extra.lastfm_api_secret}
              onChange={(lastfm_api_secret) => setExtra({ ...extra, lastfm_api_secret })}
              saved={!!settings?.lastfm_api_key_set}
              what="Last.fm shared secret"
              placeholder="Shared secret"
              className="min-w-48 flex-1"
            />
            <SaveButton state={lastfmSaving.state} variant="secondary" className="h-11" disabled={!extra.lastfm_api_key.trim() || !extra.lastfm_api_secret.trim()} />
          </div>
          {settings?.lastfm_api_key_set && (
            <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ lastfm_api_key: '', lastfm_api_secret: '' })}>
              Remove key
            </Button>
          )}
        </form>
      </SettingsSection>
      <SettingsSection
        icon={Clapperboard}
        title="Watch history (Trakt, Simkl)"
        status={[settings?.trakt_set && 'Trakt', settings?.simkl_set && 'Simkl'].filter(Boolean).join(', ') || 'Optional'}
        description="Lets people keep their Trakt or Simkl account in step with what they watch. Letterboxd needs nothing here. Keys stay on this server and are never shown again."
      >
        <form
          className="flex flex-col gap-3"
          onSubmit={submit(traktSaving, () => ({ trakt_client_id: extra.trakt_client_id.trim() || undefined, trakt_client_secret: extra.trakt_client_secret.trim() || undefined }))}
        >
          <Label htmlFor="trakt-id">Trakt app: client ID and secret</Label>
          <p className="text-sm text-muted-foreground">
            <a href="https://trakt.tv/oauth/applications/new" target="_blank" rel="noopener" className={linkClass}>
              Make a Trakt app
            </a>{' '}
            with the redirect URI urn:ietf:wg:oauth:2.0:oob, then paste its client ID and secret.
          </p>
          <div className="flex flex-wrap gap-3">
            <SecretField id="trakt-id" value={extra.trakt_client_id} onChange={(trakt_client_id) => setExtra({ ...extra, trakt_client_id })} saved={!!settings?.trakt_set} what="Trakt client ID" placeholder="Client ID" className="min-w-48 flex-1" />
            <SecretField value={extra.trakt_client_secret} onChange={(trakt_client_secret) => setExtra({ ...extra, trakt_client_secret })} saved={!!settings?.trakt_set} what="Trakt client secret" placeholder="Client secret" className="min-w-48 flex-1" />
            <SaveButton state={traktSaving.state} variant="secondary" className="h-11" disabled={!extra.trakt_client_id.trim() || !extra.trakt_client_secret.trim()} />
          </div>
          {settings?.trakt_set && (
            <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ trakt_client_id: '', trakt_client_secret: '' })}>
              Remove Trakt app
            </Button>
          )}
        </form>
        <form className="flex flex-col gap-3" onSubmit={submit(simklSaving, () => ({ simkl_client_id: extra.simkl_client_id.trim() || undefined }))}>
          <Label htmlFor="simkl-id">Simkl app: client ID</Label>
          <p className="text-sm text-muted-foreground">
            <a href="https://simkl.com/settings/developer/new/" target="_blank" rel="noopener" className={linkClass}>
              Make a Simkl app
            </a>
            , then paste its client ID.
          </p>
          <div className="flex flex-wrap gap-3">
            <SecretField id="simkl-id" value={extra.simkl_client_id} onChange={(simkl_client_id) => setExtra({ ...extra, simkl_client_id })} saved={!!settings?.simkl_set} what="Simkl client ID" placeholder="Client ID" className="min-w-48 flex-1" />
            <SaveButton state={simklSaving.state} variant="secondary" className="h-11" disabled={!extra.simkl_client_id.trim()} />
          </div>
          {settings?.simkl_set && (
            <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ simkl_client_id: '' })}>
              Remove Simkl app
            </Button>
          )}
        </form>
      </SettingsSection>
      <SettingsSection icon={Languages} title="Language for movie info" status={settings?.language ?? language}>
      <form className="flex flex-col gap-3" onSubmit={submit(languageSaving, () => ({ language }))}>
        <Label htmlFor="metadata-language">Language code</Label>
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
          <SaveButton state={languageSaving.state} variant="secondary" className="h-11" />
        </div>
      </form>
      </SettingsSection>
      </CardGrid>
      {error && (
        <p className="mt-4 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </ServerSettingsLayout>
  )
}
