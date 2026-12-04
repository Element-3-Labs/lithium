import { describe, expect, it } from 'vitest'
import { guard, type GuardState } from '../src/lib/guard'

const user: GuardState = { disconnected: false, needsSetup: false, signedIn: true, adminOf: () => false }
const admin: GuardState = { ...user, adminOf: (key) => key === 'home' }
const out: GuardState = { ...user, signedIn: false }

describe('guard', () => {
  it('sends a fresh server to setup', () => {
    expect(guard('/', '', { ...out, needsSetup: true })).toBe('/setup')
    expect(guard('/setup', '', { ...out, needsSetup: true })).toBeNull()
  })
  it('asks signed-out people to sign in and comes back', () => {
    expect(guard('/title/tmdb-4', '?x=1', out)).toBe('/login?next=%2Ftitle%2Ftmdb-4%3Fx%3D1')
    expect(guard('/login', '', out)).toBeNull()
    expect(guard('/join/abc', '', out)).toBeNull()
    expect(guard('/setup', '', out)).toBe('/login')
  })
  it('lets signed-in people sign in to another server only', () => {
    expect(guard('/login', '', user)).toBe('/')
    expect(guard('/login', '?server=claudy', user)).toBeNull()
  })
  it('keeps a server’s administration for its admins', () => {
    expect(guard('/server/home/users', '', user)).toBe('/')
    expect(guard('/server/home/users', '', admin)).toBeNull()
    expect(guard('/server/claudy/users', '', admin)).toBe('/')
    expect(guard('/settings', '', user)).toBeNull()
    expect(guard('/libraries/home/3', '', user)).toBeNull()
  })
  it('connects first in an app', () => {
    expect(guard('/', '', { ...out, disconnected: true })).toBe('/connect')
    expect(guard('/connect', '', { ...out, disconnected: true })).toBeNull()
    expect(guard('/connect', '', user)).toBeNull()
  })
  it('keeps an app signed out of every server on its servers, or who’s watching', () => {
    const app = { ...out, app: true }
    expect(guard('/', '', app)).toBe('/settings/servers')
    expect(guard('/settings/servers', '', app)).toBeNull()
    expect(guard('/connect', '', app)).toBeNull()
    expect(guard('/login', '?server=claudy', app)).toBeNull()
    expect(guard('/', '', { ...app, household: true })).toBe('/profiles')
    expect(guard('/profiles', '', { ...app, household: true })).toBeNull()
  })
  it('drops trailing slashes', () => {
    expect(guard('/search/', '?q=a', admin)).toBe('/search?q=a')
  })
})
