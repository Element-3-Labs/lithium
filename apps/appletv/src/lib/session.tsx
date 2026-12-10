import type { Schemas } from '@lithium/api-client'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Platform } from 'react-native'
import { createClient as client, unwrap } from '@lithium/core'
import { storage } from './storage'
import { testSignIn } from './testSignIn'

type User = Schemas['User']

interface Session {
  /** False until saved values are read. */
  ready: boolean
  server: string | null
  serverName: string | null
  /** The server's public key (`/health`), which names it in title and library addresses; '' until known. */
  key: string
  token: string | null
  user: User | null
  api: ReturnType<typeof client>
  connect: (server: string, name: string) => Promise<void>
  signIn: (username: string, password: string) => Promise<void>
  /** Adopts a session from the profile picker. */
  adopt: (session: Schemas['Session']) => Promise<void>
  /** The person as the server answers after a change (PATCH /me). */
  setUser: (user: User) => void
  signOut: () => Promise<void>
  forgetServer: () => Promise<void>
}

const SessionContext = createContext<Session | null>(null)
export const DEVICE_NAME = Platform.isTV ? (Platform.OS === 'ios' ? 'Apple TV' : 'Android TV') : Platform.OS === 'web' ? 'Lithium desktop' : 'Lithium app'

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [server, setServer] = useState<string | null>(null)
  const [serverName, setServerName] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [key, setKey] = useState('')
  const api = useMemo(() => client(server ?? '', token), [server, token])
  useEffect(() => {
    setKey('')
    if (server) void unwrap(client(server).GET('/api/v1/health')).then((h) => setKey(h.public_key), () => {})
  }, [server])

  const signOut = useCallback(async () => {
    if (server && token) void client(server, token).POST('/api/v1/auth/logout').catch(() => {})
    await storage.remove('token')
    setToken(null)
    setUser(null)
  }, [server, token])

  // Saved server and token, then who we are (a refused token signs out).
  useEffect(() => {
    void (async () => {
      // An unreadable store (e.g. no keychain entitlement) starts the app signed out instead of on a spinner forever.
      const [keptServer, savedName, keptToken] = await Promise.all([storage.get('server'), storage.get('serverName'), storage.get('token')]).catch(
        () => [null, null, null] as const,
      )
      const seeded = testSignIn()
      const savedServer = keptServer ?? seeded?.server ?? null
      const savedToken = keptServer ? keptToken : (seeded?.token ?? null)
      setServer(savedServer)
      setServerName(savedName)
      if (savedServer && savedToken) {
        try {
          setUser(await unwrap(client(savedServer, savedToken).GET('/api/v1/me')))
          setToken(savedToken)
        } catch (e) {
          if ((e as { status?: number }).status === 401) await storage.remove('token')
          else setToken(savedToken)
        }
      }
      setReady(true)
    })()
  }, [])

  const adopt = useCallback(async (session: Schemas['Session']) => {
    await storage.set('token', session.token)
    setToken(session.token)
    setUser(session.user)
  }, [])

  const value: Session = {
    ready,
    server,
    serverName,
    key,
    token,
    user,
    api,
    connect: async (address, name) => {
      await Promise.all([storage.set('server', address), storage.set('serverName', name), storage.remove('token')])
      setServer(address)
      setServerName(name)
      setToken(null)
      setUser(null)
    },
    signIn: async (username, password) => {
      const session = await unwrap(client(server ?? '').POST('/api/v1/auth/login', { body: { username, password, device_name: DEVICE_NAME } }))
      await adopt(session)
    },
    adopt,
    setUser,
    signOut,
    forgetServer: async () => {
      await signOut()
      await Promise.all([storage.remove('server'), storage.remove('serverName')])
      setServer(null)
      setServerName(null)
    },
  }
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): Session {
  const session = useContext(SessionContext)
  if (!session) throw new Error('useSession outside SessionProvider')
  return session
}
