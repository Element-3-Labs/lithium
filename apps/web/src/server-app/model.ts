/** The Lithium Server app's view of its server (see apps/server-app/src-tauri/src/server.rs). */
export type Phase = 'stopped' | 'starting' | 'running' | 'stopping' | 'restarting' | 'crashed'

export interface Snapshot {
  phase: Phase
  port: number
  version: string | null
  needsSetup: boolean
  addresses: string[]
  error: string | null
  suggestedPort: number | null
  restartIn: number | null
}

export interface Settings {
  dataDir: string | null
  share: boolean
  startAtLogin: boolean
  startServer: boolean
  autoUpdate: boolean
  port: number
  hardwareAcceleration: boolean
  maxTranscodes: number | null
}

export type Tone = 'success' | 'warning' | 'danger' | 'muted'
export type Action = 'setup' | 'open' | 'start' | null

/** What the status tab says, and its main action. */
export function describe(s: Snapshot): { title: string; detail: string; tone: Tone; action: Action } {
  switch (s.phase) {
    case 'running':
      return {
        title: 'Running',
        detail: s.needsSetup ? 'Your server is ready to set up.' : `Lithium ${s.version ?? ''} on port ${s.port}`.replace('  ', ' '),
        tone: 'success',
        action: s.needsSetup ? 'setup' : 'open',
      }
    case 'starting':
      return { title: 'Starting…', detail: `On port ${s.port}`, tone: 'warning', action: null }
    case 'stopping':
      return { title: 'Stopping…', detail: 'Letting what plays now finish.', tone: 'warning', action: null }
    case 'restarting':
      return { title: 'Restarting…', detail: 'Finishing a restore from a backup.', tone: 'warning', action: null }
    case 'crashed':
      return {
        title: 'Stopped unexpectedly',
        detail: s.restartIn != null ? `${s.error ?? ''} Restarting in ${s.restartIn} s.`.trim() : (s.error ?? ''),
        tone: 'danger',
        action: 'start',
      }
    default:
      return { title: 'Stopped', detail: s.error ?? 'Nobody can reach your library until it starts.', tone: s.error ? 'danger' : 'muted', action: 'start' }
  }
}

export type Level = 'ERROR' | 'WARN' | 'INFO' | 'DEBUG' | 'TRACE'
export type LevelFilter = 'all' | 'warnings' | 'errors'

export interface LogLine {
  time: string | null
  level: Level | null
  message: string
}

/** One line of the server log: JSON from the server, or plain text (a panic, FFmpeg). */
export function parseLine(line: string): LogLine {
  try {
    const entry = JSON.parse(line) as { timestamp?: unknown; level?: unknown; fields?: { message?: unknown } & Record<string, unknown>; target?: unknown }
    if (entry && typeof entry === 'object' && typeof entry.level === 'string') {
      const { message, ...rest } = entry.fields ?? {}
      const extra = Object.entries(rest)
        .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
        .join(' ')
      return {
        time: typeof entry.timestamp === 'string' ? entry.timestamp.slice(11, 19) : null,
        level: entry.level.toUpperCase() as Level,
        message: [typeof message === 'string' ? message : '', extra].filter(Boolean).join(' '),
      }
    }
  } catch {
    // Not JSON: shown as it is.
  }
  return { time: null, level: null, message: line }
}

/** Lines at the chosen level or above. Plain lines always show: they are often the error itself. */
export function keep(line: LogLine, filter: LevelFilter): boolean {
  if (filter === 'all' || line.level == null) return true
  if (filter === 'errors') return line.level === 'ERROR'
  return line.level === 'ERROR' || line.level === 'WARN'
}
