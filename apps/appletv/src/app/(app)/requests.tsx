import type { Schemas } from '@lithium/api-client'
import { formatDateTime, unwrap } from '@lithium/core'
import { useFocusEffect } from 'expo-router'
import { Disc3, Film, MicVocal, Search, Tv } from 'lucide-react-native'
import { useCallback, useState } from 'react'
import { Text, View } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { Focusable } from '@/components/Focusable'
import { openTitle } from '@/components/ItemMenu'
import { RequestDialog } from '@/components/NotHere'
import { Page, PageTitle, SectionTitle } from '@/components/Page'
import { Skeleton } from '@/components/Skeleton'
import { Button, ErrorText, Pill, SearchField } from '@/components/ui'
import { useArtwork, useTheme } from '@/lib/artwork'
import { requestsChanged, useReloadOn } from '@/lib/events'
import { addsDirectly, canRequest, REQUEST_KINDS, REQUEST_STATE, type RequestKind } from '@/lib/requests'
import { ServerScope, useServers, useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'

type Candidate = Schemas['RequestCandidate']
type TitleRequest = Schemas['TitleRequest']

const PLACEHOLDER: Record<RequestKind, string> = { movie: 'A movie’s title', show: 'A show’s name', album: 'An album or an artist', artist: 'An artist or a band' }

/**
 * Requests (web pages/requests.tsx in TV mode): ask the server for a movie, a show or an album, and follow
 * what was asked (Open once here, Withdraw while waiting). Focus lands on that list. No admin answers here.
 * The list reloads when the page comes back in front, and as the server's events say it changed.
 */
export default function Requests() {
  // The servers that let this person ask; with several, pills choose which one (web: the Server row).
  const servers = useServers().inUse.filter((s) => s.user && canRequest(s.user))
  const [chosen, setChosen] = useState<string | null>(null)
  const server = servers.find((s) => s.key === chosen) ?? servers[0]
  return (
    <ServerScope server={server?.key}>
      <Ask key={server?.key} servers={servers.length > 1 ? servers : []} onServer={setChosen} />
    </ServerScope>
  )
}

function Ask({ servers, onServer }: { servers: { key: string; name: string }[]; onServer: (key: string) => void }) {
  const { api, key, user } = useSession()
  const theme = useTheme()
  useArtwork(null)
  const [kind, setKind] = useState<RequestKind>('movie')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Candidate[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState<Candidate | null>(null)
  const [mine, setMine] = useState<TitleRequest[] | null>(null)
  const [failed, setFailed] = useState('')

  const loadMine = useCallback(async () => {
    setMine(await unwrap(api.GET('/api/v1/requests')).catch((): TitleRequest[] => []))
  }, [api])
  useFocusEffect(
    useCallback(() => {
      void loadMine()
    }, [loadMine]),
  )
  useReloadOn(requestsChanged, () => void loadMine(), 800, key)

  async function search() {
    if (!query.trim()) return
    setSearching(true)
    setError('')
    try {
      setResults(await unwrap(api.GET('/api/v1/requests/search', { params: { query: { kind, q: query.trim() } } })))
    } catch (e) {
      setError((e as Error).message)
      setResults([])
    } finally {
      setSearching(false)
    }
  }

  async function cancel(request: TitleRequest) {
    setFailed('')
    try {
      await unwrap(api.DELETE('/api/v1/requests/{id}', { params: { path: { id: request.id } } }))
      void loadMine()
    } catch (e) {
      setFailed((e as Error).message)
    }
  }

  if (!canRequest(user))
    return (
      <Page>
        <View style={{ maxWidth: px(576), gap: space[3] }}>
          <PageTitle>Requests</PageTitle>
          <Text style={[type.body, { color: colors.muted }]}>None of your servers lets you ask for titles. Ask the person who runs it to allow requests for you.</Text>
        </View>
      </Page>
    )
  const noun = REQUEST_KINDS.find((k) => k.value === kind)!.noun

  return (
    <Page>
      <View style={{ gap: space[10] }}>
        <View style={{ gap: space[2] }}>
          <PageTitle>Requests</PageTitle>
          <Text style={[type.body, { maxWidth: px(672), color: colors.muted }]}>
            Ask for a movie, a show, an album or an artist that isn’t here yet. {addsDirectly(user) ? 'What you ask for is added and downloaded right away.' : 'An admin of the server accepts it, then it’s downloaded for you.'}
          </Text>
        </View>

        <View accessibilityLabel="Ask for a title" style={{ gap: space[5] }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[6], rowGap: space[3] }}>
          {servers.length > 0 && (
            <View accessibilityLabel="Server" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
              {servers.map((s) => (
                <Pill key={s.key} label={s.name || 'Unnamed server'} on={s.key === key} onPress={() => onServer(s.key)} />
              ))}
            </View>
          )}
          <View accessibilityLabel="Kind" style={{ flexDirection: 'row', gap: space[2] }}>
            {REQUEST_KINDS.map((k) => (
              <Pill
                key={k.value}
                label={k.label}
                on={k.value === kind}
                onPress={() => {
                  setKind(k.value)
                  setResults(null)
                }}
              />
            ))}
          </View>
          </View>
          <View style={{ maxWidth: px(672), flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <SearchField value={query} onChangeText={setQuery} onSubmitEditing={() => void search()} label={kind === 'album' ? 'Album or artist' : kind === 'artist' ? 'Artist’s name' : `${noun} title`} placeholder={PLACEHOLDER[kind]} width={px(520)} />
            <Button large primary label="Search" disabled={searching || !query.trim()} icon={<Search size={px(16)} color={theme.accentForeground} />} onPress={() => void search()} />
          </View>
          <View accessibilityState={{ busy: searching }}>
            <ErrorText>{error}</ErrorText>
            {results?.length === 0 && !error && <Text style={[type.body, { color: colors.muted }]}>Nothing found. Try the original title, or fewer words.</Text>}
            {results && results.length > 0 && (
              <View style={{ maxWidth: px(1024), flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
                {results.map((r) => (
                  <View key={r.provider_id} style={{ width: `${50 - 0.5}%` }}>
                    <CandidateRow candidate={r} kind={kind} server={key} onChoose={() => setChosen(r)} />
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>

        <View style={{ gap: space[4] }}>
          <SectionTitle>What you asked for</SectionTitle>
          <ErrorText>{failed}</ErrorText>
          {mine === null ? (
            <View style={{ gap: space[3] }}>
              {[1, 2].map((n) => (
                <Skeleton key={n} style={{ height: px(96), maxWidth: px(768), borderRadius: radius.xl }} />
              ))}
            </View>
          ) : !mine.length ? (
            <Text style={[type.body, { color: colors.muted }]}>Nothing yet. Search above, choose the right title, and send your request.</Text>
          ) : (
            <View style={{ maxWidth: px(768), gap: space[3] }}>
              {mine.map((r, i) => (
                <AskedRow key={r.id} request={r} server={key} first={i === 0} onWithdraw={() => void cancel(r)} />
              ))}
            </View>
          )}
        </View>
      </View>
      {chosen && (
        <RequestDialog
          candidate={{ ...chosen, kind }}
          direct={addsDirectly(user)}
          onClose={() => setChosen(null)}
          onSent={() => {
            setChosen(null)
            void search()
            void loadMine()
          }}
        />
      )}
    </Page>
  )
}

/** A requested title's poster (an album's cover, an artist's picture), with an icon when there's none (web RequestCover). */
function RequestCover({ url, kind, width }: { url?: string | null; kind: string; width: number }) {
  const theme = useTheme()
  const Icon = kind === 'artist' ? MicVocal : kind === 'album' ? Disc3 : kind === 'show' ? Tv : Film
  return (
    <View style={{ width, aspectRatio: kind === 'album' || kind === 'artist' ? 1 : 2 / 3, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: kind === 'artist' ? width / 2 : radius.md, backgroundColor: theme.surfaceRaised }}>
      {url ? <AuthImage path={url} width={width} style={{ width: '100%', height: '100%' }} /> : <Icon size={px(20)} color={colors.muted} />}
    </View>
  )
}

/** One of the person's requests: its state, and Open once here or Withdraw while it waits. Focus lands on the first. */
function AskedRow({ request: r, server, first, onWithdraw }: { request: TitleRequest; server: string; first: boolean; onWithdraw: () => void }) {
  const theme = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[4], borderRadius: radius.xl, backgroundColor: theme.surface, padding: space[4] }}>
      <RequestCover url={r.poster_url} kind={r.kind} width={px(56)} />
      <View style={{ flex: 1, minWidth: 0, gap: space[1] }}>
        <Text style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
          {r.title} {r.year ? <Text style={{ fontWeight: '400', color: colors.muted }}>{r.year}</Text> : null}
        </Text>
        {r.artist ? <Text style={[type.bodySm, { color: colors.muted }]}>{r.artist}</Text> : null}
        <Text style={[type.bodySm, { color: REQUEST_STATE[r.state].color }]}>{REQUEST_STATE[r.state].label}</Text>
        <Text style={[type.bodySm, { color: colors.muted }]}>Requested {formatDateTime(r.created_at)}</Text>
        {r.state === 'refused' && r.reason ? <Text style={[type.bodySm, { color: colors.muted }]}>“{r.reason}”</Text> : null}
      </View>
      {r.item_id ? <Button autoFocus={first} label="Open" onPress={() => openTitle(`s-${server}-${r.item_id}`)} /> : r.state === 'pending' ? <Button ghost autoFocus={first} label="Withdraw" onPress={onWithdraw} /> : null}
    </View>
  )
}

/** One search result: open it to ask, or see that it's here, coming or asked for already. */
function CandidateRow({ candidate: r, kind, server, onChoose }: { candidate: Candidate; kind: RequestKind; server: string; onChoose: () => void }) {
  const theme = useTheme()
  const status = r.item_id ? 'Available' : r.request_id ? 'Requested' : r.wanted ? 'Coming soon' : null
  const asked = !r.item_id && !!r.request_id
  return (
    <Focusable
      accessibilityRole={r.item_id ? 'link' : 'button'}
      accessibilityLabel={[r.title, r.year, status].filter(Boolean).join(', ')}
      accessibilityState={{ disabled: asked }}
      disabled={asked}
      onPress={() => (r.item_id ? openTitle(`s-${server}-${r.item_id}`) : onChoose())}
      radius={radius.lg}
      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[4], borderRadius: radius.lg, backgroundColor: theme.surface, padding: space[3], opacity: asked ? 0.6 : 1 }}
    >
      <RequestCover url={r.poster_url} kind={kind} width={px(56)} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[type.body, { fontWeight: '500', color: colors.foreground }]}>
          {r.title} {r.year ? <Text style={{ fontWeight: '400', color: colors.muted }}>{r.year}</Text> : null}
        </Text>
        {r.artist ? (
          <Text numberOfLines={1} style={[type.bodySm, { color: colors.muted }]}>
            {r.artist}
          </Text>
        ) : null}
        {status ? (
          <Text style={[type.bodySm, { marginTop: space[1], color: r.item_id ? colors.success : colors.info }]}>{status}</Text>
        ) : r.overview ? (
          <Text numberOfLines={2} style={[type.bodySm, { marginTop: space[1], color: colors.muted }]}>
            {r.overview}
          </Text>
        ) : null}
      </View>
    </Focusable>
  )
}
