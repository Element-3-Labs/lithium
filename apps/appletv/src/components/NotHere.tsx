import type { Schemas } from '@lithium/api-client'
import { formatRuntime, isoDay, mergeScores, parseRef, unwrap } from '@lithium/core'
import type { Detail, Found } from '@lithium/core/src/discover/cache'
import { titleDetail } from '@lithium/core/src/discover/detail'
import { configureProviders } from '@lithium/core/src/discover/tmdb'
import { type Href, router } from 'expo-router'
import { Disc3, Film, Inbox, ListEnd, ListPlus, Play, Radio, Shuffle, Tv } from 'lucide-react-native'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useArtwork, useTheme } from '@/lib/artwork'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { AuthImage } from './AuthImage'
import { CastRow } from './CastRow'
import { Focusable } from './Focusable'
import { Grid, useTileWidth } from './Grid'
import { ItemMenuButton, type MenuAction, openMenu } from './ItemMenu'
import { airDay, NextAiring } from './NextAiring'
import { Page } from './Page'
import { ScoreChips } from './ScoreChips'
import { Skeleton } from './Skeleton'
import { COVER, Facts, TitleHeader } from './TitleHeader'
import { SeasonList } from './title/SeasonList'
import { TrackList } from './title/TrackList'
import { Button, Dialog, ErrorText, Field, TextButton } from './ui'

type TitleRequest = Schemas['TitleRequest']
type Asking = { kind: 'movie' | 'show' | 'album'; provider_id: string; title: string; year?: number | null; artist?: string | null; overview?: string | null; poster_url?: string | null }

/** What each state means to the requester, and its colour (web lib/requests.ts). */
const REQUEST_STATE: Record<Schemas['RequestState'], { label: string; color: string }> = {
  pending: { label: 'Waiting for an answer', color: colors.warning },
  accepted: { label: 'Accepted, looking for it', color: colors.info },
  downloading: { label: 'Downloading', color: colors.info },
  available: { label: 'Available', color: colors.success },
  refused: { label: 'Refused', color: colors.danger },
}

const askingFor = (detail: Detail): Asking => ({ kind: detail.request!.kind, provider_id: detail.request!.providerId, title: detail.title, year: detail.year, artist: detail.artist, overview: detail.overview, poster_url: detail.poster })
const ADMIN = ['owner', 'admin']

/**
 * A title no library has (web components/NotHere.tsx): its details from the providers, with Request to
 * add as the main action, the request's state once asked, Stream now for a streaming library, an
 * album's tracks, an artist's albums, a show's seasons and the cast.
 * shortcut: previews need the play queue (appletv-music): they open its stub page; there is no trailer
 * (no YouTube player on tvOS); an artist's albums don't say yet whether they're here or requested
 * (Discover's tiles come with appletv-explore).
 */
export function NotHere({ reference }: { reference: string }) {
  const { api, user, key } = useSession()
  const [detail, setDetail] = useState<Detail | 'needs-key' | 'unreachable' | null | undefined>(undefined)
  const [requests, setRequests] = useState<Map<string, TitleRequest>>(new Map())
  const [libraries, setLibraries] = useState<Schemas['Library'][]>([])
  const [omdb, setOmdb] = useState<Detail['scores']>([])
  const [asking, setAsking] = useState<Asking | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const found = typeof detail === 'object' && detail ? detail : null
  const canRequest = !!user && (ADMIN.includes(user.role) || user.requests !== 'none')
  useArtwork(null)

  const loadRequests = useCallback(async () => {
    const mine = await unwrap(api.GET('/api/v1/requests')).catch((): TitleRequest[] => [])
    // Newest first wins.
    setRequests(new Map([...mine].reverse().map((r) => [`${r.kind} ${r.provider_id}`, r])))
  }, [api])
  useEffect(() => {
    let live = true
    configureProviders({ tmdbKey: () => process.env.EXPO_PUBLIC_TMDB_KEY || undefined, language: () => user?.content_language || 'en-US' })
    setDetail(undefined)
    void titleDetail(reference, user?.max_age ?? null)
      .catch(() => 'unreachable' as const)
      .then((loaded) => live && setDetail(loaded))
    void loadRequests()
    void unwrap(api.GET('/api/v1/libraries')).then(setLibraries, () => {})
    return () => {
      live = false
    }
  }, [reference, attempt, api, user, loadRequests])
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
        <Notice title="This isn’t available" body={detail === 'needs-key' ? 'Movie details need a TMDB key in this app.' : 'It may have been removed, or it isn’t shared with you.'} />
      </Page>
    )

  const kind = found.kind
  const want = kind === 'movie' ? 'movies' : kind === 'show' ? 'shows' : null
  const streamTargets = want ? libraries.filter((l) => l.source === 'indexers' && l.kind === want) : []
  const request = found.request && requests.get(`${found.request.kind} ${found.request.providerId}`)
  const asked = request && request.state !== 'refused' ? request : null
  const canAsk = !!found.request && canRequest && !asked
  const previews = found.tracks.filter((t) => t.preview)
  // shortcut: previews play in the play queue (appletv-music); its stub page meanwhile.
  const queue = () => router.push('/queue')
  const ask: MenuAction[] = canAsk ? [{ label: 'Request to add', icon: Inbox, onSelect: () => setAsking(askingFor(found)), group: true }] : []
  /** Adds the title to a streaming library and opens it there (its check starts at once). */
  const stream = async (library: Schemas['Library']) => {
    const ref = parseRef(reference)
    if (ref?.by !== 'provider') return
    try {
      const item = await unwrap(api.POST('/api/v1/libraries/{id}/titles', { params: { path: { id: library.id } }, body: { provider: ref.provider, id: ref.id } }))
      router.replace(`/title/s-${key}-${item.id}` as Href)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const menu: MenuAction[] = [
    ...(previews.length
      ? [
          { label: 'Play previews', icon: Play, onSelect: queue },
          { label: 'Shuffle previews', icon: Shuffle, onSelect: queue },
          { label: 'Play next', icon: ListPlus, onSelect: queue },
          { label: 'Add to queue', icon: ListEnd, onSelect: queue },
        ]
      : []),
    ...ask,
    ...streamTargets.map((library) => ({ label: `Add to ${library.name}`, icon: Radio, onSelect: () => void stream(library) })),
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
                kind !== 'artist' && !streamTargets.length && <Text style={[type.body, { color: colors.muted }]}>Not on your servers.</Text>
              )}
              {streamTargets[0] && <Button large primary={!canAsk} autoFocus={!canAsk} label="Stream now" icon={<Radio size={px(16)} color={canAsk ? colors.foreground : colors.accentForeground} />} onPress={() => void stream(streamTargets[0]!)} />}
              {previews.length > 0 && <Button large label="Play previews" icon={<Play size={px(16)} color={colors.foreground} fill={colors.foreground} />} onPress={queue} />}
              <ItemMenuButton actions={menu} />
            </>
          }
          after={found.next && <NextAiring next={found.next} />}
        >
          <ScoreChips scores={mergeScores(found.scores, omdb)} />
          {found.overview ? <Text style={[type.bodyLg, { maxWidth: px(18 * 0.55 * 68), color: 'rgba(236,236,236,0.9)' }]}>{found.overview}</Text> : null}
          <ErrorText>{error}</ErrorText>
        </TitleHeader>

        {found.tracks.length > 0 && (
          <Section title="Tracks">
            <TrackList
              rows={found.tracks.map((t) => ({ key: String(t.n), number: t.n, title: t.title, length: t.length }))}
              onActivate={queue}
              onMenu={(_, at) =>
                openMenu(
                  [
                    { label: 'Play preview', icon: Play, onSelect: queue },
                    { label: 'Play next', icon: ListPlus, onSelect: queue },
                    { label: 'Add to queue', icon: ListEnd, onSelect: queue },
                    ...ask,
                  ],
                  at,
                )
              }
            />
          </Section>
        )}

        {found.albums.length > 0 && (
          <Section title="Albums">
            <Grid rowGap={space[10]}>
              {found.albums.map((album) => (
                <ProviderTile key={album.ref} title={album} />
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
      {asking && <RequestDialog candidate={asking} direct={!!user && (ADMIN.includes(user.role) || user.requests === 'auto')} onClose={() => setAsking(null)} onSent={() => (setAsking(null), void loadRequests())} />}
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

/** An album from a provider (an artist not here): its cover, title and year, opening its page. */
function ProviderTile({ title }: { title: Found }) {
  const theme = useTheme()
  const width = useTileWidth()
  return (
    <Focusable accessibilityRole="link" accessibilityLabel={title.title} onPress={() => router.push(`/title/${encodeURIComponent(title.ref)}` as Href)} radius={radius.lg} style={{ gap: space[3] }}>
      <View style={{ width, aspectRatio: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: theme.surfaceRaised }}>
        {title.poster ? <AuthImage path={title.poster} width={width} style={{ width: '100%', height: '100%' }} /> : null}
      </View>
      <View style={{ paddingHorizontal: space[0.5] }}>
        <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
          {title.title}
        </Text>
        {title.subtitle ? (
          <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
            {title.subtitle}
          </Text>
        ) : null}
      </View>
    </Focusable>
  )
}

/** "Request to add" (web components/RequestDialog.tsx): the title, and an optional message for the admins. */
function RequestDialog({ candidate, direct, onClose, onSent }: { candidate: Asking; direct: boolean; onClose: () => void; onSent: () => void }) {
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
    <Dialog open onClose={onClose} title={`Request to add ${candidate.title}`} description={direct ? 'It goes on the wanted list and downloads when found.' : 'An admin of the server sees your request and answers it.'} width={px(576)}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[5] }}>
        <View style={{ width: px(96), aspectRatio: candidate.kind === 'album' ? 1 : 2 / 3, borderRadius: radius.md, overflow: 'hidden', backgroundColor: theme.surfaceRaised }}>
          {candidate.poster_url ? <AuthImage path={candidate.poster_url} width={px(96)} style={{ width: '100%', height: '100%' }} /> : null}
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
      <Field label="Message (optional)" value={message} onChangeText={setMessage} maxLength={1000} placeholder={direct ? 'A note for the record' : 'Why you’d like it, which version…'} />
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] }}>
        <Button ghost label="Cancel" onPress={onClose} />
        <Button primary autoFocus label="Send my request" disabled={sending} onPress={() => void send()} />
      </View>
    </Dialog>
  )
}
