import type { Schemas } from '@lithium/api-client'
import { languageName, PREFERRED_LANGUAGES, unwrap } from '@lithium/core'
import { Languages, MessageSquareText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import { CardGrid } from '@/components/SettingsCard'
import SettingsLayout, { usePersonalServer } from '@/components/SettingsLayout'
import { AnswerAloudSwitch } from '@/components/settings/DeviceControls'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/connection'
import { useTitle } from '@/lib/head'
import { localeChoices } from '@/lib/language'
import { session, useSession } from '@/lib/session'
import { answerAloud } from '@/lib/speak'

/** Each server's settings are their own: choosing another server reloads the page. */
export const keyByFullPath = true

const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ code, name: languageName(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name))
const subtitleModes: { value: Schemas['SubtitleMode']; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'forced', label: 'Only for foreign dialogue and signs' },
  { value: 'always', label: 'Always' },
]

export default function Page() {
  usePersonalServer()
  useTitle('Languages · Lithium')
  const { user } = useSession()
  const aloud = answerAloud.use()
  const spoken = localeChoices.find((c) => c.value === user?.spoken_language)?.label
  const [languages, setLanguages] = useState({ spoken_language: '', content_language: '', audio_language: '', subtitle_mode: 'forced' as Schemas['SubtitleMode'], subtitle_language: '' })

  useEffect(() => {
    if (!user) return
    setLanguages({ spoken_language: user.spoken_language ?? '', content_language: user.content_language ?? '', audio_language: user.audio_language ?? '', subtitle_mode: user.subtitle_mode, subtitle_language: user.subtitle_language ?? '' })
  }, [user])

  async function save() {
    try {
      session.user.set(await unwrap(api().PATCH('/api/v1/me', { body: { ...languages } })))
      toast.success('Saved')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <SettingsLayout title="Languages" description="The language you speak, and the languages of what you watch." cards>
      <CardGrid>
        <SettingsSection icon={Languages} title="Your languages" scope="everywhere" status={spoken ? `You speak ${spoken}` : 'The same as this device'} defaultOpen>
          <form
            className="flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="spoken-language">Language you speak</Label>
              <Choice
                id="spoken-language"
                value={languages.spoken_language}
                onChange={(spoken_language) => setLanguages({ ...languages, spoken_language })}
                options={[{ value: '', label: 'Same as this device' }, ...localeChoices]}
              />
              <p className="text-sm text-muted-foreground">Voice commands and dictation listen for it; spoken replies use it.</p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="content-language">Language of descriptions</Label>
              <Choice
                id="content-language"
                value={languages.content_language}
                onChange={(content_language) => setLanguages({ ...languages, content_language })}
                options={[{ value: '', label: 'Same as this device' }, ...localeChoices]}
              />
              <p className="text-sm text-muted-foreground">Titles and summaries in your libraries and Discover. The app itself is in English for now.</p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="audio-language">Audio</Label>
              <Choice
                id="audio-language"
                value={languages.audio_language}
                onChange={(audio_language) => setLanguages({ ...languages, audio_language })}
                options={[{ value: '', label: 'Same as the file' }, ...languageChoices.map((l) => ({ value: l.code, label: l.name }))]}
              />
              <p className="text-sm text-muted-foreground">Plays this language when a file has it.</p>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Subtitles</legend>
              {subtitleModes.map((mode) => (
                <label key={mode.value} className="flex cursor-pointer items-center gap-3 py-1">
                  <input
                    type="radio"
                    value={mode.value}
                    checked={languages.subtitle_mode === mode.value}
                    onChange={() => setLanguages({ ...languages, subtitle_mode: mode.value })}
                    className="accent-[var(--primary)]"
                  />
                  {mode.label}
                </label>
              ))}
            </fieldset>
            {languages.subtitle_mode === 'always' && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="subtitle-language">Subtitle language</Label>
                <Choice
                  id="subtitle-language"
                  value={languages.subtitle_language}
                  onChange={(subtitle_language) => setLanguages({ ...languages, subtitle_language })}
                  required
                  placeholder="Choose a language"
                  options={languageChoices.map((l) => ({ value: l.code, label: l.name }))}
                />
              </div>
            )}
            <Button type="submit" variant="secondary" className="self-start">
              Save languages
            </Button>
          </form>
        </SettingsSection>
        <SettingsSection icon={MessageSquareText} title="Spoken replies" scope="device" status={aloud ? 'On' : 'Off'}>
          <AnswerAloudSwitch />
        </SettingsSection>
      </CardGrid>
    </SettingsLayout>
  )
}
