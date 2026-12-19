import type { Schemas } from '@lithium/api-client'
import { languageName, PREFERRED_LANGUAGES, unwrap } from '@lithium/core'
import { Download, KeyRound, UserRound } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import SecretField from '@/components/SecretField'
import SaveButton from '@/components/SaveButton'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { CardGrid } from '@/components/SettingsCard'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { type Saving, useSaving } from '@/hooks/useSaving'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'

const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ code, name: languageName(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name))

export default function Page() {
  useTitle('Subtitles · Lithium')
  const [settings, setSettings] = useState<Schemas['SubtitleSettings'] | null>(null)
  const [key, setKey] = useState('')
  const [account, setAccount] = useState({ username: '', password: '' })
  const [languages, setLanguages] = useState<string[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    void unwrap(api().GET('/api/v1/settings/subtitles')).then((s) => {
      setSettings(s)
      setAccount((a) => ({ ...a, username: s.username ?? '' }))
      setLanguages([...s.languages])
    })
  }, [])

  const keySaving = useSaving()
  const accountSaving = useSaving()
  const languagesSaving = useSaving()

  async function save(body: Schemas['UpdateSubtitleSettings'], saving?: Saving) {
    setError('')
    try {
      const request = unwrap(api().PUT('/api/v1/settings/subtitles', { body }))
      setSettings(await (saving?.track(request) ?? request))
      setKey('')
      setAccount((a) => ({ ...a, password: '' }))
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const submit = (saving: Saving, body: () => Schemas['UpdateSubtitleSettings']) => (e: FormEvent) => {
    e.preventDefault()
    void save(body(), saving)
  }

  return (
    <ServerSettingsLayout title="Subtitles" description="Find subtitles on OpenSubtitles from the player, and get them automatically for new downloads." cards>
      <CardGrid>
      <SettingsSection icon={KeyRound} title="OpenSubtitles" status={!settings ? 'Loading…' : settings.api_key_set ? 'Key saved' : 'No key yet'} warning={!!settings && !settings.api_key_set} defaultOpen={!!settings && !settings.api_key_set}>
      <form className="flex flex-col gap-4" onSubmit={submit(keySaving, () => ({ api_key: key.trim() }))}>
        <p className="text-muted-foreground">
          {settings?.api_key_set ? (
            'Searching uses your OpenSubtitles API key.'
          ) : (
            <>
              Searching needs a free API key.{' '}
              <a href="https://www.opensubtitles.com/en/consumers" target="_blank" rel="noopener" className="text-primary underline underline-offset-4">
                Create one on OpenSubtitles
              </a>
              , then paste it here.
            </>
          )}
        </p>
        <div className="flex gap-3">
          <SecretField value={key} onChange={setKey} saved={!!settings?.api_key_set} what="OpenSubtitles API key" placeholder="Paste your key" className="flex-1" />
          <SaveButton state={keySaving.state} className="h-11" disabled={!key.trim()}>Save key</SaveButton>
        </div>
        {settings?.api_key_set && (
          <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ api_key: '' })}>
            Remove key
          </Button>
        )}
      </form>
      </SettingsSection>

      <SettingsSection icon={UserRound} title="Account" status={settings?.username ? `Signed in as ${settings.username}` : 'Optional'}>
      <form className="flex flex-col gap-4" onSubmit={submit(accountSaving, () => ({ username: account.username.trim(), password: account.password || undefined }))}>
        <p className="text-sm text-muted-foreground">
          Without an account, OpenSubtitles allows a few downloads a day. Your account raises that limit. The password stays on this server and is never shown again.
        </p>
        <div className="flex flex-wrap gap-3">
          <Input
            value={account.username}
            onChange={(e) => setAccount({ ...account, username: e.target.value })}
            aria-label="OpenSubtitles username"
            placeholder="Username"
            autoComplete="off"
            className="h-11 min-w-0 flex-1"
          />
          <SecretField
            value={account.password}
            onChange={(password) => setAccount({ ...account, password })}
            saved={!!settings?.password_set}
            what="OpenSubtitles password"
            placeholder="Password"
            className="min-w-48 flex-1"
          />
          <SaveButton state={accountSaving.state} variant="secondary" className="h-11">Save account</SaveButton>
        </div>
        {settings?.username && (
          <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ username: '' })}>
            Remove account
          </Button>
        )}
      </form>
      </SettingsSection>

      <SettingsSection
        icon={Download}
        title="Get automatically"
        status={settings?.languages.length ? settings.languages.map((c) => languageName(c) ?? c).join(', ') : 'Off'}
        warning={!settings?.api_key_set && languages.length > 0}
      >
      <form className="flex flex-col gap-4" onSubmit={submit(languagesSaving, () => ({ languages }))}>
        <p className="text-sm text-muted-foreground">
          When a movie or episode arrives, Lithium downloads subtitles in these languages if the file doesn't have them. Only subtitles made for that exact file or title are taken.
        </p>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">Languages</legend>
          {languageChoices.map((l) => (
            <label
              key={l.code}
              className="cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring"
            >
              <input
                type="checkbox"
                value={l.code}
                checked={languages.includes(l.code)}
                onChange={(e) => setLanguages(e.target.checked ? [...languages, l.code] : languages.filter((c) => c !== l.code))}
                className="sr-only"
              />
              {l.name}
            </label>
          ))}
        </fieldset>
        {!settings?.api_key_set && languages.length > 0 && <p className="text-sm text-warning">This needs the API key above.</p>}
        <SaveButton state={languagesSaving.state} variant="secondary" className="self-start">Save languages</SaveButton>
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
