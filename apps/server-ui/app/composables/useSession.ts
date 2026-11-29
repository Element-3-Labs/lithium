import type { Schemas } from '@lithium/api-client'

type User = Schemas['User']

/** Signed-in user and setup state, loaded once and shared. */
export function useSession() {
  const user = useState<User | null>('session-user', () => null)
  const needsSetup = useState<boolean | null>('session-needs-setup', () => null)
  const loaded = useState('session-loaded', () => false)
  const api = useApi()

  async function load(force = false) {
    if (loaded.value && !force) return
    const setup = await unwrap(api.GET('/api/v1/setup'))
    needsSetup.value = setup.needs_setup
    if (!setup.needs_setup) {
      const me = await api.GET('/api/v1/me')
      user.value = me.response.ok ? (me.data ?? null) : null
    }
    loaded.value = true
  }

  async function signOut() {
    await api.POST('/api/v1/auth/logout')
    user.value = null
    await navigateTo('/login')
  }

  const isAdmin = computed(() => user.value?.role === 'owner' || user.value?.role === 'admin')

  return { user, needsSetup, isAdmin, load, signOut }
}
