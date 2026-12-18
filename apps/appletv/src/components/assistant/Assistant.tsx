import { actionLabel, type AssistantAction, type AssistantAnswer, applyChange, changeDetails, isChange } from '@lithium/core'
import { motion } from '@lithium/tokens'
import { Mic, RotateCcw, Sparkles } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { usePathname } from 'expo-router'
import { ScrollView, StyleSheet, Text, TVFocusGuideView, useWindowDimensions, View } from 'react-native'
import Animated, { cancelAnimation, Easing, FadeIn, FadeOut, SlideInRight, SlideOutRight, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { Focusable } from '@/components/Focusable'
import { PosterTile } from '@/components/PosterTile'
import { Button } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { assistantButton, assistantInfo, assistantOpen, assistantReady, conversation, loadAssistant, newConversation, runAction, thinking } from '@/lib/assistant'
import { floatingPanel, floatingUi } from '@/lib/floatingUi'
import { useMenuKey } from '@/lib/menuKey'
import { notice, queue } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { listen } from '@/lib/voice'
import { colors, px, radius, space, type } from '@/theme'

const SIZE = px(64)
/** The music bar's height (MusicPlayer `BAR_HEIGHT`): the button sits above it while it shows. */
const BAR = px(48) + 2 * space[3] + 1

/**
 * The assistant's floating button, bottom right (web AssistantButton): above the music bar while it
 * shows; a ring turns around it while an answer is prepared (pulses with Reduce Motion). Select opens
 * the panel, which listens at once.
 */
export function AssistantButton() {
  const { api, key } = useSession()
  const shown = assistantButton.use()
  assistantInfo.use()
  const busy = thinking.use()
  const open = assistantOpen.use()
  const music = queue.use()
  const floating = floatingUi.use()
  const theme = useTheme()
  const reduced = useReducedMotion()
  const turn = useSharedValue(0)
  useEffect(() => void loadAssistant(api, key), [api, key])
  useEffect(() => {
    if (!busy) return void cancelAnimation(turn)
    turn.value = 0
    turn.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.linear }), -1)
  }, [busy, turn])
  const ring = useAnimatedStyle(() => (reduced ? { opacity: 0.4 + 0.6 * Math.abs(Math.sin(turn.value * Math.PI)) } : { transform: [{ rotate: `${turn.value * 360}deg` }] }))
  if (!shown || open || !assistantReady(key)) return null
  const inset = floating ? space[3] : 0
  const bar = !!music && !music.closed
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', right: space[6], bottom: (bar ? BAR + 2 * inset : inset) + space[4] }}>
      <Focusable
        accessibilityRole="button"
        accessibilityLabel={busy ? 'Assistant: answering…' : 'Ask the assistant'}
        onPress={() => {
          assistantOpen.set(true)
          if (!conversation.get().exchanges.length) listen.current?.(true)
        }}
        radius={radius.full}
        style={{ width: SIZE, height: SIZE, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surfaceRaised, borderWidth: 1, borderColor: theme.border }}
      >
        <Sparkles size={px(26)} color={theme.accent} />
        {busy && <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { margin: -px(6), borderRadius: radius.full, borderWidth: px(3), borderColor: 'transparent', borderTopColor: theme.accent, borderRightColor: theme.accent }, ring]} />}
      </Focusable>
    </View>
  )
}

/** The assistant's panel along the right edge (web AssistantPanel, as the queue's): the conversation, tiles and buttons; Speak asks. */
export function AssistantPanel() {
  const { api, key } = useSession()
  const open = assistantOpen.use()
  const info = assistantInfo.use()
  const { exchanges } = conversation.use()
  const busy = thinking.use()
  const theme = useTheme()
  const floating = floatingUi.use()
  const { height } = useWindowDimensions()
  useMenuKey(() => (open ? (assistantOpen.set(false), true) : false))
  // A title opened from an answer closes the panel.
  const path = usePathname()
  useEffect(() => {
    assistantOpen.set(false)
  }, [path])
  if (!open) return null
  const model = info?.models.find((m) => m.id === info.effective)?.name
  const act = (answer: AssistantAnswer, action: AssistantAnswer['actions'][number]) =>
    void runAction(api, key, action, answer.sections.flatMap((s) => s.items)).catch((e: Error) => notice.set({ text: e.message, tone: 'error' }))
  return (
    <Animated.View entering={FadeIn.duration(motion.sheetIn)} exiting={FadeOut.duration(150)} style={[StyleSheet.absoluteFill, { flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.8)' }]}>
      <Animated.View entering={SlideInRight.duration(motion.sheetIn).easing(Easing.bezier(0.2, 0.8, 0.2, 1))} exiting={SlideOutRight.duration(150)} style={[{ width: px(640), height, overflow: 'hidden', borderLeftWidth: 1, borderColor: theme.border, backgroundColor: colors.surfaceRaisedFlat }, floating && { ...floatingPanel, height: height - 2 * space[3], margin: space[3], borderColor: theme.border }]}>
        <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight accessibilityLabel="Assistant" style={{ flex: 1 }}>
          <View style={{ gap: space[3], borderBottomWidth: 1, borderColor: theme.border, paddingHorizontal: space[5], paddingTop: space[5], paddingBottom: space[4] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
              <Sparkles size={px(20)} color={theme.accent} />
              <Text accessibilityRole="header" style={[type.title, { fontSize: px(20), lineHeight: px(28), color: colors.foreground }]}>
                Assistant
              </Text>
            </View>
            <Text style={[type.bodySm, { color: colors.muted }]}>{model ? `Answered by ${model}` : 'Ask for something to watch or listen to.'}</Text>
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              <Button small primary autoFocus={!exchanges.length} label="Speak" icon={<Mic size={px(16)} color={colors.background} />} onPress={() => listen.current?.(true)} />
              {exchanges.length > 0 && <Button small ghost label="New conversation" icon={<RotateCcw size={px(16)} color={colors.foreground} />} onPress={() => newConversation(key)} />}
            </View>
          </View>
          <ScrollView contentContainerStyle={{ padding: space[5], gap: space[6] }}>
            {!exchanges.length && <Text style={[type.body, { color: colors.muted }]}>Press Speak, then hold the Siri button: “a horror movie for tonight”, “a playlist of calm jazz”, “what is this show about?”.</Text>}
            {exchanges.map((exchange, i) => (
              <View key={i} style={{ gap: space[3] }}>
                <Text style={[type.body, { alignSelf: 'flex-end', maxWidth: '85%', borderRadius: radius.xl, backgroundColor: theme.surfaceRaised, paddingHorizontal: space[4], paddingVertical: space[2], color: colors.foreground }]}>{exchange.question}</Text>
                {exchange.error ? <Text style={[type.body, { color: colors.danger }]}>{exchange.error}</Text> : null}
                {exchange.answer && (
                  <View style={{ gap: space[4] }}>
                    {exchange.answer.reply ? <Text style={[type.body, { color: colors.foreground }]}>{exchange.answer.reply}</Text> : null}
                    {exchange.answer.sections.map((section, s) => (
                      <View key={s} style={{ gap: space[2] }}>
                        {section.title ? <Text style={[type.body, { fontWeight: '600', color: colors.foreground }]}>{section.title}</Text> : null}
                        <ScrollView horizontal contentContainerStyle={{ gap: space[4], paddingVertical: space[4] }}>
                          {section.items.map((item, t) => (
                            <PosterTile key={item.id} item={item} server={key} width={px(150)} autoFocus={i === exchanges.length - 1 && s === 0 && t === 0} />
                          ))}
                        </ScrollView>
                      </View>
                    ))}
                    {exchange.answer.actions.some((a) => !isChange(a)) && (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                        {exchange.answer.actions
                          .filter((a) => !isChange(a))
                          .map((action, a) => (
                            <Button key={a} small primary={a === 0} label={actionLabel(action)} onPress={() => act(exchange.answer!, action)} />
                          ))}
                      </View>
                    )}
                    {exchange.answer.actions.filter(isChange).map((action, a) => (
                      <ChangeCard key={a} action={action} />
                    ))}
                  </View>
                )}
              </View>
            ))}
            {busy && <Text style={[type.body, { color: colors.muted }]}>Thinking…</Text>}
          </ScrollView>
        </TVFocusGuideView>
      </Animated.View>
    </Animated.View>
  )
}

type ChangeState = { step: 'waiting' | 'applying' | 'applied' | 'cancelled' } | { step: 'failed'; error: string }

/**
 * A change an admin's assistant prepared (web ChangeCard): what it does and what it sends, made
 * only when Apply is pressed.
 */
// shortcut: the card's outcome lives in the card; reopened, the panel offers Apply again (the server refuses what's gone).
function ChangeCard({ action }: { action: AssistantAction }) {
  const { api } = useSession()
  const [state, setState] = useState<ChangeState>({ step: 'waiting' })
  const [first, ...fields] = changeDetails(action)
  async function apply() {
    setState({ step: 'applying' })
    try {
      await applyChange(api, action)
      setState({ step: 'applied' })
    } catch (e) {
      setState({ step: 'failed', error: (e as Error).message })
    }
  }
  const open = state.step === 'waiting' || state.step === 'applying' || state.step === 'failed'
  return (
    <View accessibilityLabel={actionLabel(action)} style={{ gap: space[3], borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space[4] }}>
      <View style={{ gap: space[1] }}>
        <Text style={[type.body, { fontWeight: '600', color: colors.foreground }]}>{actionLabel(action)}</Text>
        <Text style={[type.bodySm, { color: colors.muted }]}>Waits for you: nothing changes until you press Apply.</Text>
      </View>
      <View style={{ gap: space[1] }}>
        <Text style={[type.bodySm, { color: colors.foreground }]}>{first}</Text>
        {fields.map((line, i) => (
          <Text key={i} style={[type.bodySm, { color: colors.muted }]}>
            {line}
          </Text>
        ))}
      </View>
      {state.step === 'failed' ? <Text style={[type.bodySm, { color: colors.danger }]}>{state.error}</Text> : null}
      {open ? (
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Button small primary disabled={state.step === 'applying'} label={state.step === 'applying' ? 'Applying…' : state.step === 'failed' ? 'Try again' : 'Apply'} onPress={() => void apply()} />
          <Button small disabled={state.step === 'applying'} label="Cancel" onPress={() => setState({ step: 'cancelled' })} />
        </View>
      ) : (
        <Text accessibilityLiveRegion="polite" style={[type.bodySm, { color: state.step === 'applied' ? colors.success : colors.muted }]}>
          {state.step === 'applied' ? 'Applied.' : 'Cancelled: nothing changed.'}
        </Text>
      )}
    </View>
  )
}
