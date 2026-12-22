import type { Schemas } from '@lithium/api-client'
import { formatRuntime, isCurrent, isoDay, mergeScores, parseRef, previewEntry, shuffled, unwrap } from '@lithium/core'
import type { Detail, Found } from '@lithium/core/src/discover/cache'
import { titleDetail } from '@lithium/core/src/discover/detail'
import { type Href, router } from 'expo-router'
import { Disc3, Film, Inbox, ListEnd, ListPlus, MicVocal, Play, Radio, Shuffle, Tv } from 'lucide-react-native'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { Description } from '@/components/Description'
import { useArtwork, useTheme } from '@/lib/artwork'
import { addsDirectly, canRequest, REQUEST_STATE } from '@/lib/requests'
import { useProviders, useTileStatus } from '@/lib/discover'
import { streamTargets, useLibraries } from '@/lib/libraries'
import { addToQueue, copies, playNext, playNow, queue } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { CastRow } from './CastRow'
import { DiscoverTile } from './DiscoverTile'
import { Grid } from './Grid'
import { ItemMenuButton, type MenuAction, openMenu } from './ItemMenu'
import { airDay, NextAiring } from './NextAiring'
import { Page } from './Page'
import { ScoreChips } from './ScoreChips'
import { Skeleton } from './Skeleton'
import { COVER, Facts, TitleHeader } from './TitleHeader'
import { SeasonList } from './title/SeasonList'
import { TrackList } from './title/TrackList'
import { Button, Dialog, ErrorText, Input, styles as ui, TextButton } from './ui'

type TitleRequest = Schemas['TitleRequest']
export type Asking = { kind: 'movie' | 'show' | 'album' | 'artist'; provider_id: string; title: string; year?: number | null; artist?: string | null; overview?: string | null; poster_url?: string | null }

const askingFor = (detail: Detail): Asking => ({ kind: detail.request!.kind, provider_id: detail.request!.providerId, title: detail.title, year: detail.year, artist: detail.artist, overview: detail.overview, poster_url: detail.poster })

/**
 * A title no library has (web components/NotHere.tsx): its details from the providers, with Request to
 * add as the main action, the request's state once asked, Stream now for a streaming library, an
 * album's tracks, an artist's albums, a show's seasons and the cast.
 * Its previews play in the music bar. shortcut: there is no trailer (no YouTube player on tvOS).
 */
export function NotHere({ reference, action, into }: { reference: string; action?: string; into?: string }) {
  const { api, user, key } = useSession()
  const playing = queue.use()
  const { maxAge } = useProviders()
  const [detail, setDetail] = useState<Detail | 'needs-key' | 'unreachable' | null | undefined>(undefined)
  const [requests, setRequests] = useState<Map<string, TitleRequest>>(new Map())
  const libraries = useLibraries()
  /** A tile's "Request to add" or "Add to …" ran once (`?do=request`, `?do=stream&in=<library>`). */
  const acted = useRef(false)
  const [omdb, setOmdb] = useState<Detail['scores']>([])
  const [asking, setAsking] = useState<Asking | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const found = typeof detail === 'object' && detail ? detail : null
  const askable = canRequest(user)
  // The title's backdrop behind the page, as on the web (the page's FocusBackdrop dims it).
  useArtwork(found?.backdrop ? { image: found.backdrop } : null)

  const loadRequests = useCallback(async () => {
    const mine = await unwrap(api.GET('/api/v1/requests')).catch((): TitleRequest[] => [])
    // Newest first wins.
    setRequests(new Map([...mine].reverse().map((r) => [`${r.kind} ${r.provider_id}`, r])))
  }, [api])
  useEffect(() => {
    let live = true
    setDetail(undefined)
    void titleDetail(reference, maxAge)
      .catch(() => 'unreachable' as const)
      .then((loaded) => live && setDetail(loaded))
    void loadRequests()
    return () => {
      live = false
    }
  }, [reference, attempt, api, maxAge, loadRequests])
  const [checking, setChecking] = useState(false)
  /** Adds the title to a streaming library and opens it there (its check starts at once); "Checking sources…" meanwhile. */
  const stream = async (library: Schemas['Library']) => {
    const ref = parseRef(reference)
    if (ref?.by !== 'provider') return
    setChecking(true)
    try {
      const item = await unwrap(api.POST('/api/v1/libraries/{id}/titles', { params: { path: { id: library.id } }, body: { provider: ref.provider, id: ref.id } }))
      router.replace(`/title/s-${key}-${item.id}` as Href)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setChecking(false)
    }
  }
  const targets = streamTargets(libraries, found?.kind ?? '')
  const { status: albumStatus } = useTileStatus(found?.albums ?? [])
  useEffect(() => {
    if (acted.current || !found || (action !== 'request' && action !== 'stream')) return
    if (action === 'stream' && !libraries.length) return
    acted.current = true
    if (action === 'request' && found.request && askable) setAsking(askingFor(found))
    const library = targets.find((l) => String(l.id) === into)
    if (action === 'stream' && library) void stream(library)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the title (and libraries) are there
  }, [found, libraries])
  // IMDb, Rotten Tomatoes and Metacritic, from the server's OMDb key.
  useEffect(() => {
    setOmdb([])
    if (found?.imdb) void unwrap(api.GET('/api/v1/scores', { params: { query: { imdb: found.imdb } } })).then(setOmdb, () => {})
  }, [found?.imdb, api])

  if (detail === undefined)
    return (
      <Page>
        <View accessibilityState={{ busy: true }} style={{ flexDirection: 'row', gap: space[10] }}>
          <Skeleton style={{ width: COVER, aspectRatio: 2 / 3, borderRadius: radius.xl }} />
          <Skeleton style={{ flex: 1, height: px(160), borderRadius: radius.xl }} />
        </View>
      </Page>
    )
  if (detail === 'unreachable')
    return (
      <Page>
        <Notice title="Its details can’t be reached right now" body="The service that has them is busy. Try again in a moment.">
          <Button autoFocus label="Try again" onPress={() => setAttempt((n) => n + 1)} />
        </Notice>
      </Page>
    )
  if (!found)
    return (
      <Page>
        <Notice title="This isn’t available" body={detail === 'needs-key' ? 'Movie details need a TMDB key: add one in your server’s settings, under Posters and info.' : 'It may have been removed, or it isn’t shared with you.'} />
      </Page>
    )

  const kind = found.kind
  const request = found.request && requests.get(`${found.request.kind} ${found.request.providerId}`)
  const asked = request && request.state !== 'refused' ? request : null
  const canAsk = !!found.request && askable && !asked
  /** The album's previews as queue entries, by track; null where a track has none. */
  const previews = found.tracks.map((t) => (t.preview ? previewEntry({ ...t, preview: t.preview }, { album: found.title, artist: found.artist, poster: found.poster, ref: reference }) : null))
  const entries = previews.filter((e) => e !== null)
  /** Plays the album's previews from the track at `index` (the current one toggles pause). */
  const playTrack = (index: number) => {
    const entry = previews[index]
    if (entry) playNow(entries, entries.indexOf(entry))
  }
  const current = previews.findIndex((e) => e && isCurrent(playing, e))
  const ask: MenuAction[] = canAsk ? [{ label: 'Request to add', icon: Inbox, onSelect: () => setAsking(askingFor(found)), group: true }] : []
  const menu: MenuAction[] = [
    ...(entries.length
      ? [
          { label: 'Play previews', icon: Play, onSelect: () => playNow(entries) },
          { label: 'Shuffle previews', icon: Shuffle, onSelect: () => playNow(shuffled(entries)) },
          { label: 'Play next', icon: ListPlus, onSelect: () => playNext(copies(entries)) },
          { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(copies(entries)) },
        ]
      : []),
    ...ask,
    ...targets.map((library) => ({ label: `Add to ${library.name}`, icon: Radio, onSelect: () => void stream(library) })),
  ]
  const today = isoDay(new Date())
  const seasons = found.seasons.some((s) => s.number > 0) ? found.seasons.filter((s) => s.number > 0) : found.seasons
  const Fallback = kind === 'album' || kind === 'artist' ? Disc3 : kind === 'show' ? Tv : Film

  return (
    <Page>
      <View style={{ gap: space[14] }}>
        <TitleHeader
          title={found.title}
          kicker="Not in your libraries yet"
          shape={kind === 'artist' ? 'round' : kind === 'album' ? 'square' : 'poster'}
          cover={
            found.poster ? (
              <AuthImage path={found.poster} width={COVER} transition={200} style={{ width: '100%', height: '100%' }} accessibilityLabel={found.title} />
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <Fallback size={px(20)} color={colors.muted} />
              </View>
            )
          }
          meta={<Facts facts={[found.year, found.artist, formatRuntime(found.runtime), ...found.genres.slice(0, 3)]} />}
          actions={
            <>
              {canAsk ? (
                <Button large primary autoFocus label="Request to add" icon={<Inbox size={px(16)} color={colors.accentForeground} />} onPress={() => setAsking(askingFor(found))} />
              ) : asked ? (
                <>
                  <Text style={[type.body, { color: REQUEST_STATE[asked.state].color }]}>{REQUEST_STATE[asked.state].label}</Text>
                  <TextButton label="See your requests" onPress={() => router.push('/requests')} />
                </>
              ) : (
                kind !== 'artist' && !targets.length && <Text style={[type.body, { color: colors.muted }]}>{found.kind === 'show' && !found.request ? 'Not on your servers. It can be requested once TVmaze lists it.' : 'Not on your servers.'}</Text>
              )}
              {targets[0] && <Button large primary={!canAsk} autoFocus={!canAsk} label={checking ? 'Checking sources…' : 'Stream now'} disabled={checking} icon={<Radio size={px(16)} color={canAsk ? colors.foreground : colors.accentForeground} />} onPress={() => void stream(targets[0]!)} />}
              {entries.length > 0 && <Button large label="Play previews" icon={<Play size={px(16)} color={colors.foreground} fill={colors.foreground} />} onPress={() => playNow(entries)} />}
              <ItemMenuButton actions={menu} />
            </>
          }
          after={found.next && <NextAiring next={found.next} />}
        >
          <ScoreChips scores={mergeScores(found.scores, omdb)} />
          {found.overview ? <Description text={found.overview} /> : null}
          <ErrorText>{error}</ErrorText>
        </TitleHeader>

        {found.tracks.length > 0 && (
          <Section title="Tracks">
            <TrackList
              rows={found.tracks.map((t) => ({ key: String(t.n), number: t.n, title: t.title, length: t.length, preview: !!t.preview, playable: !!t.preview }))}
              current={current < 0 ? null : current}
              sounding={!playing?.paused}
              onActivate={playTrack}
              onMenu={(index, at) => {
                const entry = previews[index]
                openMenu(
                  entry
                    ? [
                        { label: 'Play preview', icon: Play, onSelect: () => playTrack(index) },
                        { label: 'Play next', icon: ListPlus, onSelect: () => playNext(copies([entry])) },
                        { label: 'Add to queue', icon: ListEnd, onSelect: () => addToQueue(copies([entry])) },
                        ...ask,
                      ]
                    : ask,
                  at,
                )
              }}
            />
          </Section>
        )}

        {found.albums.length > 0 && (
          <Section title="Albums">
            <Grid rowGap={space[10]}>
              {found.albums.map((album) => (
                <DiscoverTile key={album.ref} title={album} status={albumStatus(album)} />
              ))}
            </Grid>
          </Section>
        )}

        {seasons.length > 0 && (
          <Section title="Seasons">
            <SeasonList
              seasons={seasons.map((s) => ({
                label: `Season ${s.number}`,
                empty: s.premiere ? `Premieres ${airDay(s.premiere)}.` : 'No episodes announced yet.',
                rows: s.episodes.map((e) => ({
                  key: `${e.season}-${e.number}`,
                  number: e.number,
                  title: e.title || `Episode ${e.number}`,
                  line: e.airdate ? `${e.airdate > today ? 'Upcoming · ' : ''}${airDay(e.airdate)}` : null,
                  lineColor: e.airdate && e.airdate > today ? colors.info : undefined,
                })),
              }))}
            />
          </Section>
        )}

        <CastRow people={found.cast} />
      </View>
      {asking && <RequestDialog candidate={asking} direct={addsDirectly(user)} onClose={() => setAsking(null)} onSent={() => (setAsking(null), void loadRequests())} />}
    </Page>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View accessibilityLabel={title}>
      <Text accessibilityRole="header" style={[type.title, { marginBottom: space[6], color: colors.foreground }]}>
        {title}
      </Text>
      {children}
    </View>
  )
}

function Notice({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={{ alignItems: 'flex-start', gap: space[4], borderRadius: radius.xl, backgroundColor: theme.surface, padding: space[10] }}>
      <View style={{ gap: space[2] }}>
        <Text accessibilityRole="header" style={[type.titleSm, { fontSize: px(20), color: colors.foreground }]}>
          {title}
        </Text>
        <Text style={[type.body, { color: colors.muted }]}>{body}</Text>
      </View>
      {children}
    </View>
  )
}

/** "Request to add" (web components/RequestDialog.tsx): the title, and an optional message for the admins. */
export function RequestDialog({ candidate, direct, onClose, onSent }: { candidate: Asking; direct: boolean; onClose: () => void; onSent: () => void }) {
  const { api } = useSession()
  const theme = useTheme()
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  async function send() {
    setSending(true)
    setError('')
    try {
      await unwrap(api.POST('/api/v1/requests', { body: { kind: candidate.kind, provider_id: candidate.provider_id, message: message.trim() || undefined } }))
      onSent()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSending(false)
    }
  }
  return (
    <Dialog open onClose={onClose} title={`Request to add ${candidate.title}`} description={
        direct
          ? candidate.kind === 'artist'
            ? 'Their albums go on the wanted list and download when found, and new ones as they come out.'
            : 'It goes on the wanted list and downloads when found.'
          : 'An admin of the server sees your request and answers it.'
      } width={px(576)}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[5] }}>
        <View style={{ width: px(96), aspectRatio: candidate.kind === 'album' || candidate.kind === 'artist' ? 1 : 2 / 3, borderRadius: candidate.kind === 'artist' ? px(48) : radius.md, overflow: 'hidden', backgroundColor: theme.surfaceRaised }}>
          {candidate.poster_url ? (
            <AuthImage path={candidate.poster_url} width={px(96)} style={{ width: '100%', height: '100%' }} />
          ) : (
            // The web's RequestCover: the kind's icon when there's no cover.
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              {(() => {
                const Icon = candidate.kind === 'artist' ? MicVocal : candidate.kind === 'album' ? Disc3 : candidate.kind === 'show' ? Tv : Film
                return <Icon size={px(24)} color={colors.muted} />
              })()}
            </View>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
            {candidate.title} {candidate.year ? <Text style={{ fontWeight: '400', color: colors.muted }}>{candidate.year}</Text> : null}
          </Text>
          {candidate.artist ? <Text style={[type.bodySm, { color: colors.muted }]}>{candidate.artist}</Text> : null}
          {candidate.overview ? (
            <Text numberOfLines={4} style={[type.bodySm, { marginTop: space[2], color: colors.muted }]}>
              {candidate.overview}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={{ gap: space[2] }}>
        <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>
          Message <Text style={{ fontWeight: '400', color: colors.muted }}>(optional)</Text>
        </Text>
        <Input multiline accessibilityLabel="Message (optional)" value={message} onChangeText={setMessage} maxLength={1000} placeholder={direct ? 'A note for the record' : 'Why you’d like it, which version…'} style={[ui.input, ui.multiline, { minHeight: px(88) }]} />
      </View>
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] }}>
        <Button ghost label="Cancel" onPress={onClose} />
        <Button primary autoFocus label="Send my request" disabled={sending} onPress={() => void send()} />
      </View>
    </Dialog>
  )
}
