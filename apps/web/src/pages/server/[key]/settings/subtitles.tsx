import type { Schemas } from '@lithium/api-client'
import { languageName, PREFERRED_LANGUAGES, unwrap } from '@lithium/core'
import { type FormEvent, useEffect, useState } from 'react'
import { toast } from 'sonner'
import ServerSettingsLayout from '@/components/ServerSettingsLayout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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

  async function save(body: Schemas['UpdateSubtitleSettings'], message = 'Saved.') {
    setError('')
    try {
      setSettings(await unwrap(api().PUT('/api/v1/settings/subtitles', { body })))
      setKey('')
      setAccount((a) => ({ ...a, password: '' }))
      toast.success(message)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const submit = (body: () => Schemas['UpdateSubtitleSettings'], message?: string) => (e: FormEvent) => {
    e.preventDefault()
    void save(body(), message)
  }

  return (
    <ServerSettingsLayout title="Subtitles" description="Find subtitles on OpenSubtitles from the player, and get them automatically for new downloads.">
      <form className="flex flex-col gap-4" onSubmit={submit(() => ({ api_key: key.trim() }))}>
        <h3 className="font-semibold">OpenSubtitles</h3>
        <p className="text-muted-foreground">
          {settings?.api_key_set ? (
            'A key is saved. Paste a new one to replace it.'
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
          <Input
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-label="OpenSubtitles API key"
            placeholder={settings?.api_key_set ? 'Saved key (hidden)' : 'Paste your key'}
            autoComplete="off"
            spellCheck={false}
            className="h-11"
          />
          <Button type="submit" className="h-11" disabled={!key.trim()}>
            Save key
          </Button>
        </div>
        {settings?.api_key_set && (
          <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ api_key: '' })}>
            Remove key
          </Button>
        )}
      </form>

      <form className="mt-10 flex flex-col gap-4 border-t pt-10" onSubmit={submit(() => ({ username: account.username.trim(), password: account.password || undefined }))}>
        <h3 className="font-semibold">
          Account <span className="font-normal text-muted-foreground">(optional)</span>
        </h3>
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
          <Input
            value={account.password}
            onChange={(e) => setAccount({ ...account, password: e.target.value })}
            type="password"
            aria-label="OpenSubtitles password"
            placeholder={settings?.password_set ? 'Saved password (hidden)' : 'Password'}
            autoComplete="new-password"
            className="h-11 min-w-0 flex-1"
          />
          <Button type="submit" variant="secondary" className="h-11">
            Save account
          </Button>
        </div>
        {settings?.username && (
          <Button type="button" variant="ghost" className="self-start text-danger hover:text-danger" onClick={() => void save({ username: '' }, 'Account removed.')}>
            Remove account
          </Button>
        )}
      </form>

      <form className="mt-10 flex flex-col gap-4 border-t pt-10" onSubmit={submit(() => ({ languages }), 'Saved. New downloads get these subtitles when they’re missing.')}>
        <h3 className="font-semibold">Get automatically</h3>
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
        <Button type="submit" variant="secondary" className="self-start">
          Save languages
        </Button>
      </form>
      {error && (
        <p className="mt-4 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </ServerSettingsLayout>
  )
}
