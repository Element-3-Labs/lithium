const PUBLIC = new Set(['/login', '/setup'])
const ADMIN = ['/libraries', '/users', '/settings/metadata', '/settings/server', '/settings/indexers', '/settings/quality', '/settings/downloads', '/settings/subtitles', '/downloads', '/wanted', '/calendar']

export default defineNuxtRouteMiddleware(async (to) => {
  if (to.path.length > 1 && to.path.endsWith('/')) return navigateTo({ ...to, path: to.path.replace(/\/+$/, '') }, { replace: true })
  const session = useSession()
  await session.load()
  if (session.needsSetup.value) {
    return to.path === '/setup' ? undefined : navigateTo('/setup')
  }
  // Setup is finished, but the wizard may still be completing its later steps while signed in.
  if (to.path === '/setup') return session.user.value ? undefined : navigateTo('/login')
  // Invite links work signed in or out; the code is the authorization.
  if (to.path.startsWith('/join/')) return
  if (!session.user.value) {
    return PUBLIC.has(to.path) ? undefined : navigateTo({ path: '/login', query: { next: to.fullPath } })
  }
  if (to.path === '/login') return navigateTo('/')
  const adminOnly = ADMIN.some((prefix) => to.path === prefix || (to.path.startsWith(prefix + '/') && prefix !== '/libraries'))
  if (adminOnly && !session.isAdmin.value) return navigateTo('/')
})
