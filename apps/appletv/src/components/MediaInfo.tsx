import type { Schemas } from '@lithium/api-client'
import { type InfoFile, mediaInfoSections, unwrap } from '@lithium/core'
import { Info } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { createStore } from '@/lib/store'
import { ServerScope, useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { Focusable } from './Focusable'
import type { MenuAction } from './ItemMenu'
import { Dialog, ErrorText } from './ui'

/** The item whose media info shows (web components/MediaInfoDialog.tsx). */
const shown = createStore<{ server: string; id: number } | null>(null)

/** "Media info", a menu's last group. */
export const mediaInfoAction = (server: string, id: number): MenuAction => ({ label: 'Media info', icon: Info, onSelect: () => shown.set({ server, id }), group: true })

/** Mounted once in the shell. */
export function MediaInfo() {
  const which = shown.use()
  return which ? (
    <ServerScope server={which.server}>
      <Sheet key={`${which.server}:${which.id}`} id={which.id} />
    </ServerScope>
  ) : null
}

function Sheet({ id }: { id: number }) {
  const { api } = useSession()
  const [loaded, setLoaded] = useState<{ item: Schemas['ItemDetail']; files: InfoFile[] } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const item = await unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id } } }))
        if (!live) return
        // The item first; each file's streams as the server reads them (a file it can't read keeps its name and size).
        setLoaded({ item, files: item.files.map((file) => ({ file, info: null })) })
        const files = await Promise.all(
          item.files.map(async (file) => ({ file, info: await unwrap(api.GET('/api/v1/files/{id}/info', { params: { path: { id: file.id } } })).catch(() => null) })),
        )
        if (live) setLoaded({ item, files })
      } catch (e) {
        if (live) setError((e as Error).message)
      }
    })()
    return () => {
      live = false
    }
  }, [api, id])

  const sections = loaded ? mediaInfoSections(loaded.item, loaded.files) : []
  return (
    <Dialog open onClose={() => shown.set(null)} title={loaded?.item.title ?? 'Media info'} description="Media info" width={px(720)}>
      {error ? (
        <ErrorText>{`Couldn’t load it: ${error}`}</ErrorText>
      ) : !loaded ? (
        <Text style={[type.bodySm, { color: colors.muted }]}>Loading…</Text>
      ) : (
        // Each section takes the focus, so the remote scrolls through them.
        sections.map((section, i) => (
          <Focusable key={section.title} ring={false} hasTVPreferredFocus={i === 0} accessibilityLabel={section.title} radius={radius.md}>
            {({ focused }) => (
              <View style={{ gap: space[2], padding: space[3], marginHorizontal: -space[3], borderRadius: radius.md, backgroundColor: focused ? colors.foreground15 : undefined }}>
                <Text accessibilityRole="header" style={[type.bodySm, { fontWeight: '600', color: colors.foreground }]}>
                  {section.title}
                </Text>
                {section.rows.map(([label, value]) => (
                  <View key={label} style={{ flexDirection: 'row', gap: space[6] }}>
                    <Text style={[type.bodySm, { width: px(112), color: colors.muted }]}>{label}</Text>
                    <Text style={[type.bodySm, { flex: 1, color: colors.foreground }]}>{value}</Text>
                  </View>
                ))}
              </View>
            )}
          </Focusable>
        ))
      )}
    </Dialog>
  )
}
