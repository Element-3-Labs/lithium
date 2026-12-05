import { afterEach, describe, expect, it } from 'vitest'
import { addressKind, buildReport, fit, redact } from '@/lib/diagnostics'
import { describeControl, installDiagnostics, record, recorded, recordRequest, resetDiagnostics, ring, withoutQuery } from '@/lib/diagnosticsLog'
import { servers } from '@/lib/servers'

afterEach(() => {
  resetDiagnostics()
  document.body.innerHTML = ''
})

describe('ring', () => {
  it('keeps the last entries only', () => {
    const r = ring<number>(3)
    for (let i = 0; i < 5; i++) r.push(i)
    expect(r.list()).toEqual([2, 3, 4])
  })
})

describe('redact', () => {
  it('drops secrets and functions, strips query strings, cuts long text', () => {
    const out = redact({ token: 'abc', user: { password: 'x', name: 'Mia' }, apiKey: 'k', url: 'http://h/stream/3?token=abc', path: '/x?y=1', fn: () => 1, long: 'x'.repeat(3000) }) as Record<string, unknown>
    expect(out).not.toHaveProperty('token')
    expect(out).not.toHaveProperty('apiKey')
    expect(out.user).toEqual({ name: 'Mia' })
    expect(out.url).toBe('http://h/stream/3')
    expect(out.path).toBe('/x')
    expect(out.fn).toBeUndefined()
    expect((out.long as string).length).toBe(2001)
  })

  it('removes queries and fragments from paths', () => {
    expect(withoutQuery('/api/v1/items?x=1#a')).toBe('/api/v1/items')
  })
})

describe('describeControl', () => {
  it('names a button by its label and never reads a field value', () => {
    document.body.innerHTML = `<button aria-label="Play Heat"><span id="s">icon</span></button>
      <label for="f">Search</label><input id="f" value="secret words">
      <label><input type="checkbox" id="c"> Include diagnostics</label>
      <a href="/title/abc?x=1">Heat</a>`
    expect(describeControl(document.getElementById('s'))).toEqual({ role: 'button', name: 'Play Heat' })
    expect(describeControl(document.getElementById('f'))).toBeNull()
    expect(describeControl(document.getElementById('c'))).toEqual({ role: 'checkbox', name: 'Include diagnostics' })
    expect(describeControl(document.querySelector('a'))).toEqual({ role: 'link', name: 'Heat', href: '/title/abc' })
  })

  it('records clicks once installed', () => {
    installDiagnostics()
    document.body.innerHTML = '<button>Send</button>'
    document.querySelector('button')!.click()
    expect(recorded().timeline.at(-1)).toMatchObject({ type: 'click', role: 'button', name: 'Send' })
  })
})

describe('recordRequest', () => {
  it('keeps failed and slow calls only, without their query', () => {
    recordRequest({ method: 'GET', url: 'http://h/api/v1/items/1', status: 200, ms: 40 })
    recordRequest({ method: 'GET', url: 'http://h/api/v1/items/2?token=x', status: 500, ms: 40, requestId: 'req-2' })
    recordRequest({ method: 'POST', url: 'http://h/api/v1/scan', status: 200, ms: 4000 })
    recordRequest({ method: 'GET', url: 'http://h/api/v1/me', status: 0, ms: 10, error: 'TypeError: Failed to fetch' })
    expect(recorded().requests.map((r) => [r.path, r.status, r.requestId])).toEqual([
      ['/api/v1/items/2', 500, 'req-2'],
      ['/api/v1/scan', 200, null],
      ['/api/v1/me', 0, null],
    ])
  })
})

describe('addressKind', () => {
  it.each([
    ['', 'served'],
    ['http://192.168.1.20:8730', 'lan'],
    ['http://den.local:8730', 'lan'],
    ['https://media.example.org', 'remote'],
  ])('%s → %s', (url, kind) => expect(addressKind(url)).toBe(kind))
})

describe('buildReport', () => {
  it('has the app, servers without tokens, the timeline and server diagnostics', () => {
    servers.set([{ key: 'k1', url: 'http://192.168.1.20:8730', name: 'Den', token: 'very-secret-token', user: { role: 'owner' } as never }])
    record('page', { path: '/settings' })
    const report = buildReport({ k1: { version: '0.2.0' } })
    expect(report.app).toMatchObject({ version: __APP_VERSION__, platform: 'Web browser' })
    expect(report.servers).toEqual([{ name: 'Den', address: 'lan', signedIn: true, role: 'owner', reachable: null, diagnostics: { version: '0.2.0' } }])
    expect(JSON.stringify(report)).not.toContain('very-secret-token')
    expect(report.timeline).toEqual([expect.objectContaining({ type: 'page', path: '/settings' })])
  })
})

describe('fit', () => {
  it('halves the longest lists until the report fits', () => {
    const report: Record<string, unknown> = { timeline: Array.from({ length: 1000 }, (_, i) => ({ i, pad: 'x'.repeat(100) })), app: { v: 1 } }
    const fitted = fit(report, 20_000)
    expect(JSON.stringify(fitted, null, 2).length).toBeLessThanOrEqual(20_000)
    expect(fitted.truncated).toBe(true)
    expect(fitted.app).toEqual({ v: 1 })
  })
})
