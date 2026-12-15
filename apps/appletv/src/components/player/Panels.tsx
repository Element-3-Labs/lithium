import type { Schemas } from '@lithium/api-client'
import { NUDGE_MS, offsetLabel, qualities, SUBTITLE_SIZES, type SubtitleSize, streamInfoRows, subtitleLabel, timingSource, trackLabel, unwrap } from '@lithium/core'
import { motion } from '@lithium/tokens'
import { Check } from 'lucide-react-native'
import { type ReactNode, useEffect, useState } from 'react'
import { Modal, ScrollView, Text, TVFocusGuideView, useWindowDimensions, View } from 'react-native'
import Animated, { Easing, FadeIn, SlideInRight } from 'react-native-reanimated'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { Dialog } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { floatingPanel, floatingUi } from '@/lib/floatingUi'
import type { PlayerEpisode } from '@/lib/series'
import type { useSubtitleTiming } from '@/lib/subtitleTiming'
import { ServerScope, useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

/**
 * The web's ui/sheet on the right: it slides in (320 ms) over a black/80 scrim; focus stays inside and
 * Menu closes it. `width`: the web's `sm:max-w-sm` (24rem) or `max-w-md` (28rem).
 */
function Sheet({ open, onClose, onDismiss, title, width, children }: { open: boolean; onClose: () => void; onDismiss?: () => void; title: string; width: number; children: ReactNode }) {
  const theme = useTheme()
  const { height } = useWindowDimensions()
  // Floating UI: inset from the screen's edges, rounded and bordered all round, as the sidebar and the bars.
  const floating = floatingUi.use()
  return (
    <Modal transparent visible={open} animationType="none" onRequestClose={onClose} onDismiss={onDismiss}>
      <Animated.View entering={FadeIn.duration(motion.sheetIn)} style={{ flex: 1, flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.8)' }}>
        <Animated.View entering={SlideInRight.duration(motion.sheetIn).easing(Easing.bezier(0.2, 0.8, 0.2, 1))} style={[{ width, height, borderLeftWidth: 1, borderColor: theme.border, backgroundColor: theme.background }, floating && { ...floatingPanel, height: height - 2 * space[3], margin: space[3], borderColor: theme.border }]}>
          <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={{ flex: 1 }}>
            <ScrollView contentContainerStyle={{ paddingBottom: space[8] }}>
              <Text accessibilityRole="header" style={[type.title, { fontSize: px(20), lineHeight: px(28), letterSpacing: 0, color: colors.foreground, padding: space[6], paddingBottom: space[2] }]}>
                {title}
              </Text>
              {children}
            </ScrollView>
          </TVFocusGuideView>
        </Animated.View>
      </Animated.View>
    </Modal>
  )
}

/** A choice in a settings group: its check, the accent when chosen, a raised fill when focused. */
function Option({ checked, onSelect, children, autoFocus }: { checked: boolean; onSelect: () => void; children: ReactNode; autoFocus?: boolean }) {
  const theme = useTheme()
  return (
    <Focusable ring={false} hasTVPreferredFocus={autoFocus} accessibilityRole="radio" accessibilityState={{ checked }} onPress={onSelect}>
      {({ focused }) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[3], paddingVertical: space[2.5], borderRadius: radius.md, backgroundColor: focused ? theme.surfaceRaised : undefined }}>
          <Check size={px(16)} color={checked ? theme.accent : 'transparent'} />
          <View style={{ flex: 1, minWidth: 0 }}>{typeof children === 'string' ? <Text style={[type.body, { color: checked ? theme.accent : colors.foreground }]}>{children}</Text> : children}</View>
        </View>
      )}
    </Focusable>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: space[1] }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={[type.label, { letterSpacing: 0.025 * px(12), textTransform: 'uppercase', color: colors.muted, paddingHorizontal: space[3], paddingBottom: space[1] }]}>{label}</Text>
      {children}
    </View>
  )
}

/** Audio, subtitles (and their size) and quality (web components/player/SettingsPanel.tsx). */
export function SettingsPanel(props: {
  open: boolean
  onClose: () => void
  session: Schemas['PlaybackSession'] | null
  audio: number | null
  subtitle: number | null
  quality: number | null
  size: SubtitleSize
  onAudio: (index: number) => void
  onSubtitle: (index: number | null) => void
  onQuality: (value: number | null) => void
  onSize: (size: SubtitleSize) => void
  /** Opens "Find subtitles", for a file of this server (not a title cast here). */
  onFind?: () => void
  /** Translates the subtitles into the person's language (web SettingsPanel `translate`). */
  translate?: { language: string; busy: boolean; run: () => void }
  /** Once the sheet is gone (a dialog opened under it couldn't take the focus). */
  onDismiss?: () => void
  /** The shown subtitle's timing; absent without one. */
  timing?: ReturnType<typeof useSubtitleTiming>
}) {
  const theme = useTheme()
  const { session, audio, subtitle, quality, size } = props
  return (
    <Sheet open={props.open} onClose={props.onClose} onDismiss={props.onDismiss} title="Settings" width={px(384)}>
      <View style={{ gap: space[6], paddingHorizontal: space[3] }}>
        {session && session.audio_tracks.length > 1 && (
          <Group label="Audio">
            {session.audio_tracks.map((track) => (
              <Option key={track.index} checked={track.index === audio} onSelect={() => props.onAudio(track.index)}>
                <Text style={[type.body, { color: track.index === audio ? theme.accent : colors.foreground }]}>{trackLabel(track, track.name)}</Text>
                <Text style={[type.label, { fontWeight: '400', color: colors.muted }]}>{track.name}</Text>
              </Option>
            ))}
          </Group>
        )}

        <Group label="Subtitles">
          <Option checked={subtitle === null} autoFocus onSelect={() => props.onSubtitle(null)}>
            Off
          </Option>
          {session?.subtitle_tracks.map((track) => (
            <Option key={track.index} checked={track.index === subtitle} onSelect={() => props.onSubtitle(track.index)}>
              <Text style={[type.body, { color: track.index === subtitle ? theme.accent : colors.foreground }]}>
                {subtitleLabel(track)}
                {track.forced ? <Text style={[type.label, { fontWeight: '400', color: colors.muted }]}> · forced</Text> : null}
              </Text>
            </Option>
          ))}
          {props.onFind && (
            <Focusable ring={false} accessibilityRole="button" accessibilityLabel="Find subtitles…" onPress={props.onFind}>
              {({ focused }) => (
                <View style={{ paddingLeft: space[3] + px(16) + space[3], paddingRight: space[3], paddingVertical: space[2.5], borderRadius: radius.md, backgroundColor: focused ? theme.surfaceRaised : undefined }}>
                  <Text style={[type.body, { color: theme.accent }]}>Find subtitles…</Text>
                </View>
              )}
            </Focusable>
          )}
          {props.translate && (
            <Focusable ring={false} accessibilityRole="button" accessibilityLabel={`Translate to ${props.translate.language}…`} disabled={props.translate.busy} onPress={props.translate.run}>
              {({ focused }) => (
                <View style={{ paddingLeft: space[3] + px(16) + space[3], paddingRight: space[3], paddingVertical: space[2.5], borderRadius: radius.md, backgroundColor: focused ? theme.surfaceRaised : undefined }}>
                  <Text style={[type.body, { color: props.translate!.busy ? colors.muted : theme.accent }]}>{props.translate!.busy ? `Translating to ${props.translate!.language}…` : `Translate to ${props.translate!.language}…`}</Text>
                </View>
              )}
            </Focusable>
          )}
        </Group>

        {props.timing && <TimingControls timing={props.timing} />}

        <Group label="Subtitle size">
          {SUBTITLE_SIZES.map((value) => (
            <Option key={value} checked={value === size} onSelect={() => props.onSize(value)}>
              {value[0]!.toUpperCase() + value.slice(1)}
            </Option>
          ))}
        </Group>

        <Group label="Quality">
          {qualities.map((q) => (
            <Option key={q.label} checked={q.value === quality} onSelect={() => props.onQuality(q.value)}>
              {q.label}
            </Option>
          ))}
        </Group>
      </View>
    </Sheet>
  )
}

/** How this plays: the server's method and reasons, the source file's streams, and the server (web StreamInfo). */
export function StreamInfo({ open, onClose, session, fileId, size, quality }: { open: boolean; onClose: () => void; session: Schemas['PlaybackSession'] | null; fileId?: number; size?: number; quality: string }) {
  const { api, serverName } = useSession()
  const [info, setInfo] = useState<Schemas['MediaInfo'] | null>(null)
  useEffect(() => {
    if (!open || fileId == null) return
    let live = true
    unwrap(api.GET('/api/v1/files/{id}/info', { params: { path: { id: fileId } } })).then(
      (found) => live && setInfo(found),
      () => {},
    )
    return () => {
      live = false
    }
  }, [open, fileId, api])
  return (
    <Dialog open={open} onClose={onClose} title="Stream info">
      <View style={{ gap: space[2.5] }}>
        {streamInfoRows(session, info, { quality, server: serverName, size }).map(([label, value]) => (
          <View key={label} style={{ flexDirection: 'row', gap: space[6] }}>
            <Text style={[type.bodySm, { width: px(112), color: colors.muted }]}>{label}</Text>
            <Text style={[type.bodySm, { flex: 1, color: colors.foreground }]}>{value}</Text>
          </View>
        ))}
      </View>
    </Dialog>
  )
}

/** The season's episodes beside the picture; the one playing is marked and focused (web EpisodeList). */
export function EpisodeList({ open, onClose, episodes, current, onPlay }: { open: boolean; onClose: () => void; episodes: PlayerEpisode[]; current: { id: number; server: string }; onPlay: (episode: PlayerEpisode) => void }) {
  const theme = useTheme()
  return (
    <Sheet open={open} onClose={onClose} title="Episodes" width={px(448)}>
      <View style={{ gap: space[1], paddingHorizontal: space[3] }}>
        {episodes.map((episode) => {
          const playing = episode.id === current.id && episode.server === current.server
          return (
            <Focusable key={`${episode.server}:${episode.id}`} ring={false} hasTVPreferredFocus={playing} accessibilityRole="button" accessibilityLabel={`${playing ? `${episode.label} · Playing` : episode.label}, ${episode.title}${episode.watched ? ', watched' : ''}`} accessibilityState={{ selected: playing }} onPress={() => onPlay(episode)}>
              {({ focused }) => (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4], padding: space[3], borderRadius: radius.lg, backgroundColor: focused || playing ? theme.surfaceRaised : undefined, borderWidth: 1, borderColor: playing ? `${theme.accent.slice(0, 7)}99` : 'transparent' }}>
                  <View style={{ width: px(112), aspectRatio: 16 / 9, overflow: 'hidden', borderRadius: radius.md, backgroundColor: theme.surface }}>
                    {episode.poster ? (
                      <ServerScope server={episode.server}>
                        <AuthImage path={episode.poster} width={px(112)} style={{ width: '100%', height: '100%' }} />
                      </ServerScope>
                    ) : null}
                    {episode.progress > 0 && !episode.watched && (
                      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: px(4), backgroundColor: 'rgba(0,0,0,0.6)' }}>
                        <View style={{ height: '100%', width: `${Math.min(1, episode.progress) * 100}%`, backgroundColor: theme.accent }} />
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[type.label, { color: playing ? theme.accent : colors.muted }]}>{playing ? `${episode.label} · Playing` : episode.label}</Text>
                    <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
                      {episode.title}
                    </Text>
                  </View>
                  {episode.watched && <Check size={px(20)} color={theme.accent} accessibilityLabel="Watched" />}
                </View>
              )}
            </Focusable>
          )
        })}
      </View>
    </Sheet>
  )
}

/** Earlier / later by 0.1 s, the value and where it comes from, Sync to voices, Reset (web SettingsPanel's). */
function TimingControls({ timing }: { timing: ReturnType<typeof useSubtitleTiming> }) {
  const theme = useTheme()
  const button = (label: string, onPress: () => void, options: { accent?: boolean; disabled?: boolean; name?: string; grow?: boolean } = {}) => (
    <Focusable ring={false} accessibilityRole="button" accessibilityLabel={options.name ?? label} disabled={options.disabled} onPress={onPress} style={options.grow ? { flex: 1 } : undefined}>
      {({ focused }) => (
        <View style={{ paddingHorizontal: space[3], paddingVertical: space[2.5], borderRadius: radius.md, alignItems: 'center', backgroundColor: focused ? theme.surfaceRaised : undefined, opacity: options.disabled ? 0.5 : 1 }}>
          <Text style={[type.body, { color: options.accent ? theme.accent : colors.foreground, fontVariant: ['tabular-nums'] }]}>{label}</Text>
        </View>
      )}
    </Focusable>
  )
  return (
    <View style={{ gap: space[1] }}>
      <Text style={[type.label, { letterSpacing: 0.025 * px(12), textTransform: 'uppercase', color: colors.muted, paddingHorizontal: space[3], paddingBottom: space[1] }]}>Subtitle timing</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
        {button('−0.1 s', () => timing.nudge(-NUDGE_MS), { name: 'Subtitles 0.1 s earlier' })}
        <View style={{ flex: 1, alignItems: 'center' }} accessibilityLiveRegion="polite">
          <Text style={[type.title, { color: colors.foreground, fontVariant: ['tabular-nums'] }]}>{offsetLabel(timing.timing?.offset_ms ?? 0)}</Text>
          <Text style={[type.label, { fontWeight: '400', color: colors.muted }]}>{timing.syncing ? 'Syncing to the voices…' : timingSource(timing.timing?.source ?? null)}</Text>
        </View>
        {button('+0.1 s', () => timing.nudge(NUDGE_MS), { name: 'Subtitles 0.1 s later' })}
      </View>
      <View style={{ flexDirection: 'row', gap: space[1] }}>
        {button('Sync to voices', () => void timing.syncAgain(), { accent: true, disabled: timing.syncing, grow: true })}
        {button('Reset', timing.reset, { disabled: !timing.timing, grow: true })}
      </View>
    </View>
  )
}
