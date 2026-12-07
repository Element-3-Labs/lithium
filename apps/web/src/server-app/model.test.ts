import { describe as group, expect, it } from 'vitest'
import { describe, keep, parseLine, type Snapshot } from './model'

const base: Snapshot = { phase: 'running', port: 8730, version: '0.3.0', needsSetup: false, addresses: [], error: null, suggestedPort: null, restartIn: null }

group('describe', () => {
  it('opens Lithium when it runs, or its setup when it has no owner', () => {
    expect(describe(base)).toMatchObject({ title: 'Running', detail: 'Lithium 0.3.0 on port 8730', action: 'open' })
    expect(describe({ ...base, needsSetup: true }).action).toBe('setup')
  })

  it('offers nothing while it starts or stops', () => {
    expect(describe({ ...base, phase: 'starting' }).action).toBeNull()
    expect(describe({ ...base, phase: 'stopping' }).action).toBeNull()
    expect(describe({ ...base, phase: 'restarting' })).toMatchObject({ title: 'Restarting…', action: null })
  })

  it('says when a crashed server restarts, and offers to start it', () => {
    const crashed = describe({ ...base, phase: 'crashed', error: 'The server stopped unexpectedly.', restartIn: 10 })
    expect(crashed).toMatchObject({ tone: 'danger', action: 'start', detail: 'The server stopped unexpectedly. Restarting in 10 s.' })
  })

  it('shows why it is stopped', () => {
    expect(describe({ ...base, phase: 'stopped', error: 'Port 8730 is in use by another program.' })).toMatchObject({ tone: 'danger', detail: 'Port 8730 is in use by another program.' })
    expect(describe({ ...base, phase: 'stopped' }).tone).toBe('muted')
  })
})

group('log lines', () => {
  const json = (level: string, message: string) => JSON.stringify({ timestamp: '2026-12-07T15:31:11.123Z', level, fields: { message, port: 8730 }, target: 'lithium_server' })

  it('reads the server’s JSON lines', () => {
    expect(parseLine(json('WARN', 'slow disk'))).toEqual({ time: '15:31:11', level: 'WARN', message: 'slow disk port=8730' })
  })

  it('keeps plain lines as they are', () => {
    expect(parseLine('thread main panicked')).toEqual({ time: null, level: null, message: 'thread main panicked' })
  })

  it('filters by level, keeping plain lines', () => {
    const lines = [json('INFO', 'a'), json('WARN', 'b'), json('ERROR', 'c'), 'panic'].map(parseLine)
    expect(lines.filter((l) => keep(l, 'all'))).toHaveLength(4)
    expect(lines.filter((l) => keep(l, 'warnings')).map((l) => l.message[0])).toEqual(['b', 'c', 'p'])
    expect(lines.filter((l) => keep(l, 'errors')).map((l) => l.message[0])).toEqual(['c', 'p'])
  })
})
