import { type AppCommand, BACK_STEP, formatDuration, FORWARD_STEP, type OpenApp, playingOf, positionNow, tooOld } from '@lithium/core'
import { Laptop, Monitor, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Tv, Undo2, X } from 'lucide-react-native'
import { type ReactNode, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { Cover } from '@/components/music/MusicBar'
import { Page, PageTitle } from '@/components/Page'
import { IconButton } from '@/components/player/Controls'
import { Scrubber } from '@/components/player/Scrubber'
import { useArtwork, useTheme } from '@/lib/artwork'
import { failed, notice } from '@/lib/queue'
import { command, controlling, otherApps, takeControl, useFollowOtherApps } from '@/lib/remote'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

const KIND_ICON = { tv: Tv, browser: Monitor, desktop: Laptop } as const
const kindOf = (app: OpenApp) => ((app.report as { platform?: string } | null)?.platform ?? 'desktop') as keyof typeof KIND_ICON

/**
 * Your other apps (web components/RemotePanel.tsx and RemoteBar.tsx in TV mode): this person's other
 * open apps and what each plays. Choosing one shows its player here, which drives that app.
 * shortcut: the web's player bar drives the chosen app from every page, with its queue; here its
 * controls are on this page, without the queue's buttons.
 */
export default function Screen() {
  const { api, key } = useSession()
  useArtwork(null)
  useFollowOtherApps(api, key)
  const apps = otherApps.use()
  const held = controlling.use()
  const controlled = (held && apps?.find((a) => a.id === held.id)) ?? null
  // The position moves on between reports.
  const [clock, setClock] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  // The controlled app closed.
  useEffect(() => {
    if (held && apps && !controlled) {
      controlling.set(null)
      notice.set(`${held.device} closed`)
    }
  }, [apps, held, controlled])

  return (
    <Page>
      <View style={{ gap: space[8] }}>
        <PageTitle>Your other apps</PageTitle>
        {controlled && <RemotePlayer app={controlled} clock={clock} />}
        {apps && !apps.length ? (
          <Text style={[type.body, { color: colors.muted, maxWidth: px(640) }]}>No other app is open. Open Lithium on another computer, browser or TV with your account to control it from here.</Text>
        ) : (
          <View style={{ gap: space[1], maxWidth: px(640) }}>
            {held && <Row first icon={<Undo2 size={px(20)} color={colors.muted} />} title="This app" line="Back to its own player" onPress={() => controlling.set(null)} />}
            {(apps ?? []).map((app, index) => (
              <AppRow key={app.id} app={app} clock={clock} first={index === 0 && !held} controlled={app.id === held?.id} onChoose={() => takeControl(app)} />
            ))}
          </View>
        )}
      </View>
    </Page>
  )
}

function AppRow({ app, clock, first, controlled, onChoose }: { app: OpenApp; clock: number; first: boolean; controlled: boolean; onChoose: () => void }) {
  const theme = useTheme()
  const playing = playingOf(app)
  const Icon = KIND_ICON[kindOf(app)] ?? Laptop
  const old = tooOld(app)
  const state = old ? 'Update this app to control it' : playing ? `${playing.paused ? 'Paused' : 'Playing'} · ${playing.title}` : 'Nothing playing'
  return (
    <Row
      first={first}
      icon={playing?.poster ? <AuthImage path={playing.poster} width={px(48)} style={{ width: px(48), height: px(48) }} /> : <Icon size={px(20)} color={colors.muted} />}
      title={app.device}
      titleIcon={<Icon size={px(14)} color={colors.muted} />}
      line={controlled ? `Controlling · ${state}` : state}
      // Too old: still focusable, so the remote reaches the reason.
      onPress={old ? undefined : onChoose}
      dim={old}
      current={controlled}
    >
      {playing && playing.duration > 0 && (
        <View style={{ marginTop: space[1], height: px(4), overflow: 'hidden', borderRadius: radius.full, backgroundColor: colors.foreground10 }}>
          <View style={{ height: '100%', width: `${Math.min(100, (positionNow(playing, clock) / playing.duration) * 100)}%`, backgroundColor: theme.accent }} />
        </View>
      )}
    </Row>
  )
}

function Row({ icon, title, titleIcon, line, first, dim, current, onPress, children }: { icon: ReactNode; title: string; titleIcon?: ReactNode; line: string; first?: boolean; dim?: boolean; current?: boolean; onPress?: () => void; children?: ReactNode }) {
  const theme = useTheme()
  return (
    <Focusable
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${line}`}
      accessibilityState={{ disabled: !!dim, selected: !!current }}
      hasTVPreferredFocus={first}
      onPress={onPress ?? (() => {})}
      radius={radius.lg}
      ring={false}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[2], opacity: dim ? 0.6 : 1 }}
    >
      {({ focused }) => (
        <>
          {/* The web's focus-visible:bg-foreground/5 ring-2: a 2 px ring on the row's edge, not 3 px out. */}
          {focused && <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.lg, borderWidth: 2, borderColor: theme.accent, backgroundColor: colors.foreground5 }} />}
          <View style={{ width: px(48), height: px(48), alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: radius.md, backgroundColor: theme.surfaceRaised }}>{icon}</View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1.5] }}>
              {titleIcon}
              <Text numberOfLines={1} style={[type.body, { flexShrink: 1, fontWeight: '500', color: colors.foreground }]}>
                {title}
              </Text>
            </View>
            <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
              {line}
            </Text>
            {children}
          </View>
        </>
      )}
    </Focusable>
  )
}

/** The controlled app's player (web RemoteBar): what it plays, and its controls. */
function RemotePlayer({ app, clock }: { app: OpenApp; clock: number }) {
  const { api } = useSession()
  const theme = useTheme()
  const playing = playingOf(app)
  const send = (body: AppCommand) =>
    void command(api, app.id, body).then(
      (r) => !r.ok && notice.set(r.message || 'It didn’t work'),
      (e: Error) => failed(e),
    )
  const position = playing ? positionNow(playing, clock) : 0
  const duration = playing?.duration ?? 0
  const video = playing?.kind === 'video'
  const seek = (seconds: number) => send({ type: 'player', command: 'seek', position: Math.max(0, seconds) })
  const title = playing?.title ?? 'Nothing playing'
  return (
    <View accessibilityLabel={`Controlling ${app.device}: ${title}`} style={{ gap: space[4], padding: space[5], borderRadius: radius.lg, borderWidth: 2, borderColor: theme.accent, backgroundColor: theme.surface }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
        <Cover poster={playing?.poster} size={px(64)} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.label, { color: colors.muted }]}>{`Controlling ${app.device}`}</Text>
          <Text numberOfLines={1} style={[type.titleSm, { color: colors.foreground }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
            {playing?.subtitle ?? `On ${app.device}`}
          </Text>
        </View>
      </View>
      {duration > 0 && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
          <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(position)}</Text>
          <View style={{ flex: 1 }}>
            <Scrubber position={position} duration={duration} buffered={[]} pending={null} onSeek={seek} />
          </View>
          <Text style={[type.bodySm, { color: colors.muted }]}>{formatDuration(duration)}</Text>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        {!video && <IconButton label="Previous track" icon={SkipBack} fill disabled={!playing?.can?.previous} onPress={() => send({ type: 'player', command: 'previous' })} />}
        {video && <IconButton label="Back 10 seconds" icon={RotateCcw} disabled={!(duration > 0)} onPress={() => seek(position - BACK_STEP)} />}
        <IconButton label={playing?.paused === false ? `Pause ${title}` : `Play ${title}`} icon={playing?.paused === false ? Pause : Play} primary fill size={px(56)} iconSize={px(24)} autoFocus disabled={!playing} onPress={() => send({ type: 'player', command: 'toggle' })} />
        {video && <IconButton label="Forward 30 seconds" icon={RotateCw} disabled={!(duration > 0)} onPress={() => seek(position + FORWARD_STEP)} />}
        <IconButton label={video ? 'Next episode' : 'Next track'} icon={SkipForward} fill disabled={!playing?.can?.next} onPress={() => send({ type: 'player', command: 'next' })} />
        <View style={{ flex: 1 }} />
        <IconButton label={`Stop controlling ${app.device}`} icon={X} onPress={() => controlling.set(null)} />
      </View>
    </View>
  )
}
