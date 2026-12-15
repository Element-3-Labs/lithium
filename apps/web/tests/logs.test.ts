import { describe, expect, it } from 'vitest'
import { asText, type LogLine, shown } from '../src/lib/logs'

const line = (level: string, message: string, target = 'lithium_server::scan', fields = ''): LogLine => ({
  id: 1,
  time: '2026-12-15T10:00:00.000Z',
  level,
  target,
  message,
  fields,
  request_id: null,
})

describe('shown', () => {
  it('filters by level, area and every word of the search', () => {
    const info = line('INFO', 'Scanned Films', 'lithium_server::scan', 'added=3')
    const warn = line('WARN', 'Slow disk', 'lithium_server::storage')
    const error = line('ERROR', 'Broken file')
    expect(shown(info, 'all', 'all', '')).toBe(true)
    expect(shown(info, 'warn', 'all', '')).toBe(false)
    expect(shown(warn, 'warn', 'all', '')).toBe(true)
    expect(shown(warn, 'error', 'all', '')).toBe(false)
    expect(shown(error, 'error', 'all', '')).toBe(true)
    expect(shown(warn, 'all', 'lithium_server::scan', '')).toBe(false)
    expect(shown(info, 'all', 'all', 'films ADDED=3')).toBe(true)
    expect(shown(info, 'all', 'all', 'films missing')).toBe(false)
  })
})

describe('asText', () => {
  it('prints one line per log line, with its fields and request', () => {
    const text = asText([line('WARN', 'Slow disk', 'lithium_server::storage', 'path="/x"'), { ...line('ERROR', 'Broken'), request_id: 'abc' }])
    expect(text).toBe(
      '2026-12-15T10:00:00.000Z WARN  lithium_server::storage: Slow disk path="/x"\n' + '2026-12-15T10:00:00.000Z ERROR lithium_server::scan: Broken request_id=abc\n',
    )
  })
})
