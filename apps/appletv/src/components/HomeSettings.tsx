import type { Schemas } from '@lithium/api-client'
import { PER_ROW, unwrap } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { setHomeSections, useHomeSections } from '@/lib/homeSections'
import { useSession } from '@/lib/session'
import { openSidebarSettings } from '@/lib/sidebar'
import { colors, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'
import { Switch } from './Switch'
import { Dialog } from './ui'

const ROWS = [
  { key: 'available', label: 'Now available', help: 'What you asked for that has arrived.' },
  { key: 'next', label: 'New episodes for you', help: 'The next episode of shows you’re watching.' },
  { key: 'coming', label: 'Coming this week', help: 'New episodes and movies from your libraries in the next 7 days.' },
  { key: 'top', label: 'Top watched', help: 'The movies and shows people watched most in the last 30 days.' },
  { key: 'listened', label: 'Top listened', help: 'The albums people played most in the last 30 days.' },
  { key: 'recent', label: 'Recently added', help: 'The newest movies and episodes.' },
  { key: 'rediscover', label: 'Rediscover', help: 'Well-rated titles you haven’t watched, new each day.' },
] as const

/**
 * What Home shows (web components/HomeSettings.tsx): titles per row, the rows, and the playlists on Home.
 * Library shelves follow the sidebar. `onClose(changed)`: whether a playlist went on or off Home.
 */
export function HomeSettings({ open, onClose }: { open: boolean; onClose: (changed: boolean) => void }) {
  const { api } = useSession()
  const theme = useTheme()
  const sections = useHomeSections()
  const [playlists, setPlaylists] = useState<Schemas['PlaylistSummary'][]>([])
  const [error, setError] = useState('')
  const changed = useRef(false)
  useEffect(() => {
    if (!open) return
    changed.current = false
    void unwrap(api.GET('/api/v1/playlists')).then(setPlaylists, () => setPlaylists([]))
  }, [api, open])
  const close = () => onClose(changed.current)
  const heading = [type.bodySm, { marginTop: space[2], color: colors.muted, fontWeight: '500' as const }]
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, gap: space[4], borderRadius: radius.lg, backgroundColor: theme.surface, paddingHorizontal: space[5], paddingVertical: space[3] }

  return (
    <Dialog open={open} onClose={close} title="Home settings" description="Choose what Home shows. It follows you on every device.">
      <Text style={heading}>Titles per row</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel="Titles per row" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {PER_ROW.map((n, i) => (
          <Focusable
            key={n}
            hasTVPreferredFocus={i === 0}
            accessibilityRole="radio"
            accessibilityLabel={String(n)}
            accessibilityState={{ checked: sections.perRow === n }}
            radius={radius.full}
            onPress={() => setHomeSections({ perRow: n })}
            style={{ paddingHorizontal: space[4], paddingVertical: space[2], backgroundColor: sections.perRow === n ? theme.surfaceRaised : undefined }}
          >
            <Text style={[type.bodySm, sections.perRow === n ? { color: colors.foreground, fontWeight: '500' } : { color: colors.muted }]}>{n}</Text>
          </Focusable>
        ))}
      </View>

      <Text style={heading}>Sections</Text>
      <View style={{ gap: space[2] }}>
        {ROWS.map((r) => (
          <Focusable key={r.key} accessibilityRole="switch" accessibilityLabel={r.label} accessibilityState={{ checked: sections[r.key] }} radius={radius.lg} onPress={() => setHomeSections({ [r.key]: !sections[r.key] })} style={row}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { color: colors.foreground, fontWeight: '500' }]}>{r.label}</Text>
              <Text style={[type.bodySm, { color: colors.muted }]}>{r.help}</Text>
            </View>
            <Switch on={sections[r.key]} />
          </Focusable>
        ))}
      </View>

      <Text style={heading}>Library shelves</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space[1] }}>
        <Text style={[type.bodySm, { color: colors.muted }]}>In the sidebar’s order, without the libraries it hides.</Text>
        <Focusable
          accessibilityRole="button"
          accessibilityLabel="Customize the sidebar"
          // One dialog at a time: Home's closes, then the sidebar's opens.
          onPress={() => {
            close()
            openSidebarSettings()
          }}
        >
          <Text style={[type.bodySm, { color: theme.accent, textDecorationLine: 'underline' }]}>Customize the sidebar</Text>
        </Focusable>
      </View>

      {playlists.length > 0 && (
        <>
          <Text style={heading}>Playlists</Text>
          <View style={{ gap: space[2] }}>
            {playlists.map((p) => (
              <Focusable
                key={p.id}
                accessibilityRole="switch"
                accessibilityLabel={p.name}
                accessibilityState={{ checked: p.on_home }}
                radius={radius.lg}
                onPress={() => {
                  setError('')
                  void unwrap(api.PATCH('/api/v1/playlists/{id}/me', { params: { path: { id: p.id } }, body: { on_home: !p.on_home } })).then(
                    () => {
                      changed.current = true
                      setPlaylists((list) => list.map((q) => (q.id === p.id ? { ...q, on_home: !p.on_home } : q)))
                    },
                    (e: Error) => setError(e.message),
                  )
                }}
                style={row}
              >
                <Text numberOfLines={1} style={[type.body, { flex: 1, color: colors.foreground }]}>
                  {p.name}
                </Text>
                <Switch on={p.on_home} />
              </Focusable>
            ))}
          </View>
          {error ? (
            <Text accessibilityRole="alert" style={[type.bodySm, { color: colors.danger }]}>
              {error}
            </Text>
          ) : null}
        </>
      )}
    </Dialog>
  )
}
