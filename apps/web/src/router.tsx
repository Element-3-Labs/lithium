import { setUnauthorizedHandler } from '@lithium/core'
import { type ComponentType, useEffect, useState } from 'react'
import { createBrowserRouter, createHashRouter, Navigate, Outlet, type RouteObject, useLocation, useMatches, useNavigation } from 'react-router'
import BareLayout from './layouts/Bare'
import ServerLayout from './components/ServerLayout'
import DefaultLayout from './layouts/Default'
import { mode } from './lib/connection'
import { guard } from './lib/guard'
import { routePath } from './lib/routes'
import { household } from './lib/household'
import { loadSession, session } from './lib/session'
import { isAdminOf, leavePage, patchServer, servers, setActive } from './lib/servers'
import { recordRoute } from './lib/diagnosticsLog'

/** What a page module may export besides its component. */
type PageModule = {
  default: ComponentType
  /** `bare`: centred, without navigation (sign-in, setup, invites, profiles); `none`: the page alone (the desktop's voice window). */
  layout?: 'default' | 'bare' | 'none'
  /** Remount on query changes too, not only on path changes. */
  keyByFullPath?: boolean
}
type Handle = { layout: 'default' | 'bare' | 'none'; keyByFullPath: boolean }

const modules = import.meta.glob<PageModule>('./pages/**/*.tsx')

const pages: RouteObject[] = Object.entries(modules).map(([file, load]) => ({
  path: routePath(file),
  lazy: async () => {
    const page = await load()
    return { Component: page.default, handle: { layout: page.layout ?? 'default', keyByFullPath: !!page.keyByFullPath } satisfies Handle }
  },
}))

/** Loads the session, applies the access rules, then shows the page in its layout. */
function Root() {
  const location = useLocation()
  const matches = useMatches()
  const loaded = session.loaded.use()
  const list = servers.use()
  const needsSetup = session.needsSetup.use()
  const [error, setError] = useState('')
  // While another page's code loads, the old page stays mounted: styles.css hides it after a beat.
  const leaving = useNavigation().location?.pathname
  useEffect(() => {
    document.documentElement.toggleAttribute('data-navigating', !!leaving && leaving !== location.pathname)
  }, [leaving, location.pathname])

  useEffect(() => {
    loadSession().catch((e: Error) => setError(e.message))
    // Fetch every page's code once idle, so opening one doesn't wait for it.
    const preload = () => Object.values(modules).forEach((load) => void load().catch(() => {}))
    const idle = 'requestIdleCallback' in window ? requestIdleCallback(preload, { timeout: 5000 }) : setTimeout(preload, 3000)
    return () => ('cancelIdleCallback' in window ? cancelIdleCallback(idle as number) : clearTimeout(idle))
  }, [])

  // The desktop tray's mini player is fed by the main window: no session or sign-in of its own.
  if (location.pathname === '/tray') return <Outlet />
  if (error) return <p className="grid min-h-dvh place-items-center text-muted-foreground">{error}</p>
  if (!loaded) return null
  // Key-less API calls go to the server being administered, signed in to or set up.
  const administered = /^\/server\/([^/]+)/.exec(location.pathname)?.[1]
  const signingIn = location.pathname === '/login' || location.pathname === '/setup' ? new URLSearchParams(location.search).get('server') : null
  if (administered) setActive(decodeURIComponent(administered))
  else if (signingIn) setActive(signingIn)
  else if (location.pathname === '/setup' || location.pathname === '/login') setActive(list.find((s) => s.url === '')?.key ?? list[0]?.key ?? null)
  // Elsewhere (viewer pages) key-less calls use the first server; personal settings pick theirs.
  else if (!location.pathname.startsWith('/settings')) setActive(null)
  const redirect = guard(location.pathname, location.search, {
    disconnected: mode === 'app' && list.length === 0,
    needsSetup,
    signedIn: list.some((s) => s.user),
    app: mode === 'app',
    household: !!household.get(),
    adminOf: (key) => isAdminOf(list.find((s) => s.key === key)),
  })
  if (redirect) return <Navigate to={redirect} replace />

  const handle = matches.at(-1)?.handle as Handle | undefined
  const page = <Outlet key={handle?.keyByFullPath ? location.pathname + location.search : location.pathname} />
  if (handle?.layout === 'none') return page
  if (handle?.layout === 'bare') return <BareLayout>{page}</BareLayout>
  // A server's administration pages share its name and section links.
  return <DefaultLayout>{/^\/server\/[^/]+(\/|$)/.test(location.pathname) ? <ServerLayout>{page}</ServerLayout> : page}</DefaultLayout>
}

// TV apps that load the UI from files (Tizen, webOS, Xbox's packaged folder) open `…/index.html`
// and have no server to answer other paths: routes live in the hash there.
const fromFiles = location.protocol === 'file:' || location.pathname.endsWith('/index.html')
const createRouter = fromFiles ? createHashRouter : createBrowserRouter
export const router = createRouter([{ element: <Root />, children: pages, HydrateFallback: () => null }])

// Leaving a page cancels its own reads (a page's filters, in its query, keep them).
let shownPath = router.state.location.pathname
recordRoute(shownPath)
router.subscribe(({ location }) => {
  if (location.pathname === shownPath) return
  shownPath = location.pathname
  recordRoute(location.pathname)
  leavePage()
})

// A refused session (expired or revoked) signs out of that server only, and asks to sign in to it again.
setUnauthorizedHandler(async (url) => {
  const list = servers.get()
  const server = list.find((s) => s.url && url.startsWith(s.url + '/')) ?? list.find((s) => s.url === '' && url.startsWith(location.origin + '/'))
  // A server this device signed out of (no token): nothing expired, nothing to ask.
  if (!server || (server.url && !server.token)) return
  patchServer(server.key, { user: null, ...(server.url ? { token: null } : {}) })
  const { pathname, search } = router.state.location
  if (pathname.startsWith('/login') || pathname.startsWith('/setup') || pathname.startsWith('/connect')) return
  await router.navigate(`/login?server=${encodeURIComponent(server.key)}&next=${encodeURIComponent(pathname + search)}`)
})
