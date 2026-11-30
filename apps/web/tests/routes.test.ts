import { describe, expect, it } from 'vitest'
import { routePath } from '../src/lib/routes'

describe('file routes', () => {
  it('follows the Nuxt naming', () => {
    expect(routePath('./pages/index.tsx')).toBe('/')
    expect(routePath('./pages/login.tsx')).toBe('/login')
    expect(routePath('./pages/items/[id].tsx')).toBe('/items/:id')
    expect(routePath('./pages/settings/index.tsx')).toBe('/settings')
    expect(routePath('./pages/join/[code].tsx')).toBe('/join/:code')
  })
})
