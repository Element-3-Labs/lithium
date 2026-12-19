import type { Schemas } from '@lithium/api-client'
import { LOCALES, languageName, localeName, PREFERRED_LANGUAGES, unwrap } from '@lithium/core'
import { Languages } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Focusable } from '@/components/Focusable'
import { CardGrid, Labelled, perServer, SettingsCard, SettingsLayout } from '@/components/settings/Settings'
import { SaveButton } from '@/components/SaveButton'
import { Button, Select } from '@/components/ui'
import { useSaving } from '@/lib/useSaving'
import { useTheme } from '@/lib/artwork'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, space, type } from '@/theme'

const localeChoices = LOCALES.map((tag) => ({ value: tag as string, label: localeName(tag) }))
const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ value: code as string, label: languageName(code) ?? code })).sort((a, b) => a.label.localeCompare(b.label))
const subtitleModes: { value: Schemas['SubtitleMode']; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'forced', label: 'Only for foreign dialogue and signs' },
  { value: 'always', label: 'Always' },
]

/**
 * web pages/settings/languages.tsx, of the server chosen in "Settings for".
 */
export default perServer(Screen)

function Screen() {
  const { api, user, setUser } = useSession()
  const spoken = localeChoices.find((c) => c.value === user?.spoken_language)?.label
  const [languages, setLanguages] = useState({ spoken_language: '', content_language: '', audio_language: '', subtitle_mode: 'forced' as Schemas['SubtitleMode'], subtitle_language: '' })
  const [error, setError] = useState('')
  const saving = useSaving()

  useEffect(() => {
    if (!user) return
    setLanguages({ spoken_language: user.spoken_language ?? '', content_language: user.content_language ?? '', audio_language: user.audio_language ?? '', subtitle_mode: user.subtitle_mode, subtitle_language: user.subtitle_language ?? '' })
  }, [user])

  async function save() {
    // The web's form requires a subtitle language when subtitles are always on.
    if (languages.subtitle_mode === 'always' && !languages.subtitle_language) return setError('Choose a language')
    setError('')
    try {
      setUser(await saving.track(unwrap(api.PATCH('/api/v1/me', { body: { ...languages } }))))
    } catch (e) {
      notice.set((e as Error).message)
    }
  }

  const set = (patch: Partial<typeof languages>) => setLanguages({ ...languages, ...patch })
  return (
    <SettingsLayout title="Languages" description="The language you speak, and the languages of what you watch." cards>
      <CardGrid>
        <SettingsCard icon={Languages} title="Your languages" scope="everywhere" status={spoken ? `You speak ${spoken}` : 'The same as this device'} defaultOpen autoFocus>
          <View style={{ gap: space[5] }}>
            <Labelled label="Language you speak" hint="Your other devices’ voice commands and dictation listen for it, and their spoken replies use it. On Apple TV, Siri listens in the TV’s own language.">
              <Select label="Language you speak" value={languages.spoken_language} onChange={(spoken_language) => set({ spoken_language })} options={[{ value: '', label: 'Same as this device' }, ...localeChoices]} minWidth={px(288)} />
            </Labelled>
            <Labelled label="Language of descriptions" hint="Titles and summaries in your libraries and Discover. The app itself is in English for now.">
              <Select label="Language of descriptions" value={languages.content_language} onChange={(content_language) => set({ content_language })} options={[{ value: '', label: 'Same as this device' }, ...localeChoices]} minWidth={px(288)} />
            </Labelled>
            <Labelled label="Audio" hint="Plays this language when a file has it.">
              <Select label="Audio" value={languages.audio_language} onChange={(audio_language) => set({ audio_language })} options={[{ value: '', label: 'Same as the file' }, ...languageChoices]} minWidth={px(288)} />
            </Labelled>
            <View accessibilityLabel="Subtitles" style={{ gap: space[2] }}>
              <Text style={[type.bodySm, { marginBottom: space[2], fontWeight: '500', color: colors.foreground }]}>Subtitles</Text>
              {subtitleModes.map((mode) => (
                <Radio key={mode.value} label={mode.label} on={languages.subtitle_mode === mode.value} onPress={() => set({ subtitle_mode: mode.value })} />
              ))}
            </View>
            {languages.subtitle_mode === 'always' && (
              <Labelled label="Subtitle language">
                <Select label="Subtitle language" value={languages.subtitle_language} onChange={(subtitle_language) => set({ subtitle_language })} options={[...(languages.subtitle_language ? [] : [{ value: '', label: 'Choose a language' }]), ...languageChoices]} minWidth={px(288)} />
              </Labelled>
            )}
            {error ? <Text accessibilityRole="alert" style={[type.bodySm, { color: colors.danger }]}>{error}</Text> : null}
            <SaveButton state={saving.state} label="Save languages" onPress={() => void save()} />
          </View>
        </SettingsCard>
      </CardGrid>
    </SettingsLayout>
  )
}

/** A radio choice (the web's `input type="radio"` row): a ring, filled in the accent when chosen. */
function Radio({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Focusable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[1], alignSelf: 'flex-start' }}>
      <View style={{ width: px(16), height: px(16), borderRadius: 9999, borderWidth: 1.5, borderColor: on ? theme.accent : colors.muted, alignItems: 'center', justifyContent: 'center' }}>{on && <View style={{ width: px(8), height: px(8), borderRadius: 9999, backgroundColor: theme.accent }} />}</View>
      <Text style={[type.body, { color: colors.foreground }]}>{label}</Text>
    </Focusable>
  )
}
