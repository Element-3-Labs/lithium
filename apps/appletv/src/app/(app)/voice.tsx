import { Check } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { Page, PageTitle } from '@/components/Page'
import { Button, SearchField } from '@/components/ui'
import { useArtwork, useTheme } from '@/lib/artwork'
import { useSession } from '@/lib/session'
import { speakCommand, voice } from '@/lib/voice'
import { dictated } from '@/lib/voiceCommand'
import { colors, px, space, type } from '@/theme'

/** Quiet after dictated words before they act on their own (web `SILENCE_MS`). */
const SILENCE_MS = 1500

/**
 * Speak a command (the web's voice button in TV mode). tvOS gives apps no microphone: the field is
 * focused on arrival, so holding Siri dictates into it; dictated words act once they stop coming,
 * typed ones on Go. What came of it shows under the field, as the web's voice pill.
 */
export default function Voice() {
  const { api, key } = useSession()
  useArtwork(null)
  const theme = useTheme()
  const state = voice.use()
  const [words, setWords] = useState('')
  const wordsRef = useRef(words)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      voice.set(null)
    },
    [],
  )

  const go = (text: string) => {
    clearTimeout(timer.current)
    if (!text.trim()) return
    wordsRef.current = ''
    setWords('')
    void speakCommand(api, key, text)
  }
  const change = (next: string) => {
    const before = wordsRef.current
    wordsRef.current = next
    setWords(next)
    clearTimeout(timer.current)
    if (dictated(before, next)) timer.current = setTimeout(() => go(wordsRef.current), SILENCE_MS)
  }

  return (
    <Page>
      <View style={{ gap: space[6], maxWidth: px(720) }}>
        <PageTitle>Speak a command</PageTitle>
        <Text style={[type.body, { color: colors.muted }]}>Hold the Siri button and say what to do, like “play Daft Punk”, “pause” or “next”. Or type it, then Go.</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <SearchField autoFocus value={words} onChangeText={change} onSubmitEditing={() => go(wordsRef.current)} label="A command" placeholder="Play Daft Punk, pause, next…" />
          <Button label="Go" disabled={!words.trim()} onPress={() => go(wordsRef.current)} />
        </View>
        {state && (
          <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            {state.phase === 'working' ? <ActivityIndicator color={theme.accent} /> : <Check size={px(20)} color={theme.accent} />}
            <View style={{ flexShrink: 1 }}>
              <Text style={[type.body, { color: colors.foreground }]}>{state.phase === 'done' ? (state.result ?? state.heard) : state.heard || 'Working…'}</Text>
              {state.phase === 'done' && state.result && state.heard ? <Text style={[type.label, { fontWeight: '400', color: colors.muted }]}>{`“${state.heard}”`}</Text> : null}
            </View>
          </View>
        )}
      </View>
    </Page>
  )
}
