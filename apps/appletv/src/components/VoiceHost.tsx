import { Check, Mic } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, TextInput, type TextInputInstance, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { useSession } from '@/lib/session'
import { usePathname } from 'expo-router'
import { ask } from '@/lib/assistant'
import { listen, speakCommand, voice, type VoiceState } from '@/lib/voice'
import { dictated } from '@/lib/voiceCommand'
import { colors, px, radius, space, type } from '@/theme'

/** Quiet after dictated words before they act on their own (web `SILENCE_MS`). */
const SILENCE_MS = 1500

/**
 * The web's voice button in TV mode. tvOS gives apps no microphone: listening opens the system keyboard
 * from a hidden field, where holding Siri dictates (or the person types). Dictated words act once they
 * stop coming, typed ones on Go; closing the keyboard empty cancels. The pill shows how it went.
 */
export function VoiceHost() {
  const { api, key } = useSession()
  const input = useRef<TextInputInstance>(null)
  const words = useRef('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [value, setValue] = useState('')
  const state = voice.use()

  const path = usePathname()
  /** The words are a question for the assistant (its panel's Speak), not a command. */
  const question = useRef(false)
  const go = () => {
    clearTimeout(timer.current)
    const said = words.current.trim()
    words.current = ''
    setValue('')
    input.current?.blur()
    if (said && question.current) {
      voice.set(null)
      void ask(api, key, said, path)
    } else if (said) void speakCommand(api, key, said, path)
    else voice.set(null)
  }
  useEffect(() => {
    listen.current = (toAssistant = false) => {
      question.current = toAssistant
      words.current = ''
      setValue('')
      voice.set({ phase: 'listening', heard: '' })
      input.current?.focus()
    }
    return () => {
      listen.current = null
      clearTimeout(timer.current)
    }
  }, [])
  const change = (next: string) => {
    const before = words.current
    words.current = next
    setValue(next)
    voice.set({ phase: 'listening', heard: next })
    clearTimeout(timer.current)
    if (dictated(before, next)) timer.current = setTimeout(go, SILENCE_MS)
  }

  return (
    <>
      <View pointerEvents="none" style={styles.hidden}>
        <TextInput
          ref={input}
          value={value}
          onChangeText={change}
          onSubmitEditing={go}
          onEndEditing={() => voice.get()?.phase === 'listening' && go()}
          accessibilityLabel="Speak a command"
          placeholder="Hold the Siri button and say what to do"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
        />
      </View>
      {state && <VoicePill state={state} />}
    </>
  )
}

/** A voice command's progress at the top of the screen: heard, worked out (a spinner), then what it did (web VoicePill). */
function VoicePill({ state }: { state: VoiceState }) {
  const theme = useTheme()
  const icon = state.phase === 'listening' ? <Mic size={px(16)} color={theme.accent} /> : state.phase === 'working' ? <ActivityIndicator color={theme.accent} /> : <Check size={px(16)} color={theme.accent} />
  const text = state.phase === 'done' ? (state.result ?? state.heard) : state.heard || (state.phase === 'listening' ? 'Listening…' : 'Working…')
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', paddingTop: space[4] }]}>
      <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ maxWidth: px(576), flexDirection: 'row', alignItems: 'center', gap: space[3], borderRadius: radius.full, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surfaceRaised, paddingHorizontal: space[5], paddingVertical: space[2.5], boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -4px rgba(0,0,0,0.1)' }}>
        {icon}
        <View style={{ flexShrink: 1 }}>
          <Text numberOfLines={1} style={[type.bodySm, { color: colors.foreground }]}>{text}</Text>
          {state.phase === 'done' && state.result && state.heard ? <Text numberOfLines={1} style={[type.label, { fontWeight: '400', color: colors.muted }]}>{`“${state.heard}”`}</Text> : null}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({ hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' } })
