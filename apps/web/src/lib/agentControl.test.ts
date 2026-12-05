import { describe, expect, it, vi } from 'vitest'
import { type Levers, runCommand } from './agentControl'

function levers(): Levers & { opened: string[] } {
  const opened: string[] = []
  return {
    opened,
    navigate: (path) => void opened.push(path),
    say: vi.fn(async (text: string) => `Did: ${text}`),
    player: vi.fn((command: string) => `Player: ${command}`),
    actions: () => [{ id: 'title:play', label: 'Play', run: vi.fn() }],
  }
}

describe('agent commands', () => {
  it('opens app pages, never sign-in or setup ones', async () => {
    const l = levers()
    expect(await runCommand({ type: 'navigate', path: '/search?q=sintel' }, l)).toEqual({ ok: true, message: 'Opened /search?q=sintel' })
    for (const path of ['/login', '/setup?x=1', '/connect/abc', '//evil.example', 'https://evil.example']) {
      expect((await runCommand({ type: 'navigate', path }, l)).ok).toBe(false)
    }
    expect(l.opened).toEqual(['/search?q=sintel'])
  })

  it('runs words, player controls and the actions of what is open', async () => {
    const l = levers()
    expect(await runCommand({ type: 'say', text: 'play Sintel' }, l)).toEqual({ ok: true, message: 'Did: play Sintel' })
    expect(await runCommand({ type: 'player', command: 'pause' }, l)).toEqual({ ok: true, message: 'Player: pause' })
    expect((await runCommand({ type: 'player', command: 'explode' }, l)).ok).toBe(false)
    expect(await runCommand({ type: 'action', id: 'title:play' }, l)).toEqual({ ok: true, message: 'Play' })
    expect(await runCommand({ type: 'action', id: 'title:delete' }, l)).toEqual({ ok: false, message: 'No action title:delete here' })
  })
})
