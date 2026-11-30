import type { Schemas } from '@lithium/api-client'
import { Redirect, router } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Shelf } from '@/components/Shelf'
import { Body, Button, ErrorText, Loading, Screen } from '@/components/ui'
import { unwrap } from '@/lib/api'
import { isDesktop, openServerUi } from '@/lib/desktop'
import { useSession } from '@/lib/session'
import { colors, space, type } from '@/theme'

interface Row {
  library: Schemas['Library']
  items: Schemas['Item'][]
}

export default function Home() {
  const { ready, server, token, user, api, serverName, signOut } = useSession()
  const [continuing, setContinuing] = useState<Schemas['Item'][]>([])
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const [cont, libraries] = await Promise.all([unwrap(api.GET('/api/v1/me/continue')), unwrap(api.GET('/api/v1/libraries'))])
      setContinuing(cont)
      const pages = await Promise.all(
        libraries.map((library) => unwrap(api.GET('/api/v1/libraries/{id}/items', { params: { path: { id: library.id }, query: { limit: 20 } } })).then((page) => ({ library, items: page.items }))),
      )
      setRows(pages)
    } catch (e) {
      if ((e as { status?: number }).status === 401) await signOut()
      setError((e as Error).message)
    }
  }, [api, signOut])

  useEffect(() => {
    if (token) void load()
  }, [token, load])

  if (!ready) return <Loading />
  if (!server) return <Redirect href="/connect" />
  if (!token) return <Redirect href="/sign-in" />

  const open = (item: Schemas['Item']) => router.push({ pathname: '/item/[id]', params: { id: String(item.id) } })
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <View>
          <Text style={{ color: colors.foreground, fontSize: type.heading, fontWeight: '700' }}>{serverName ?? 'Lithium'}</Text>
          <Body muted>{user?.display_name}</Body>
        </View>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          {isDesktop && server && user?.role !== 'user' && <Button label="Server settings" onPress={() => openServerUi(server)} />}
          <Button label="Switch profile" onPress={() => router.push('/profiles')} />
          <Button label="Sign out" onPress={async () => { await signOut(); router.replace('/sign-in') }} />
        </View>
      </View>
      <ErrorText>{error}</ErrorText>
      {!rows && !error ? (
        <Loading />
      ) : (
        <View style={{ gap: space.xl }}>
          <Shelf title="Continue watching" items={continuing} onOpen={open} autoFocus />
          {rows?.map((row, n) => (
            <View key={row.library.id} style={{ gap: space.sm }}>
              <Shelf title={row.library.name} items={row.items} onOpen={open} autoFocus={!continuing.length && n === 0} />
              {row.items.length >= 20 && <Button label={`All of ${row.library.name}`} onPress={() => router.push({ pathname: '/library/[id]', params: { id: String(row.library.id) } })} />}
            </View>
          ))}
          {rows && !rows.some((r) => r.items.length) && <Body muted>Nothing to watch yet. Libraries you can see appear here once the server has scanned them.</Body>}
        </View>
      )}
    </Screen>
  )
}
