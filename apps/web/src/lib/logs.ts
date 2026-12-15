import type { Schemas } from '@lithium/api-client'

export type LogLine = Schemas['LogLine']

/** The level filter: every line, warnings and errors, or errors alone. */
export type LevelFilter = 'all' | 'warn' | 'error'

/** The newest lines a page keeps: the server keeps as many. */
export const KEPT = 5_000

/** Whether `line` passes the filters: its level, its area (`target`), and words found in its text. */
export function shown(line: LogLine, level: LevelFilter, area: string, query: string): boolean {
  if (level === 'error' && line.level !== 'ERROR') return false
  if (level === 'warn' && line.level !== 'ERROR' && line.level !== 'WARN') return false
  if (area !== 'all' && line.target !== area) return false
  const text = `${line.message} ${line.fields} ${line.target} ${line.request_id ?? ''}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

/** `lines` as a text file, one per line, as the server prints them. */
export const asText = (lines: LogLine[]) =>
  lines
    .map((l) => [l.time, l.level.padEnd(5), `${l.target}:`, l.message, l.fields, l.request_id ? `request_id=${l.request_id}` : ''].filter(Boolean).join(' '))
    .join('\n') + '\n'
