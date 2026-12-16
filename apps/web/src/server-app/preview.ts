// Dev only: the window in a plain browser, with a stand-in for the app's commands, for design
// work. `?phase=crashed` (or another phase) and `?setup` pick the state shown.
import { mockIPC } from '@tauri-apps/api/mocks'
import type { Settings, Snapshot } from './model'

const query = new URLSearchParams(location.search)
const snapshot: Snapshot = {
  phase: (query.get('phase') as Snapshot['phase']) ?? 'running',
  port: 8730,
  version: '0.3.0',
  needsSetup: query.has('setup'),
  addresses: query.has('local') ? [] : ['http://192.168.1.20:8730'],
  error: query.get('phase') === 'crashed' ? 'The server stopped unexpectedly.' : null,
  suggestedPort: null,
  restartIn: query.get('phase') === 'crashed' ? 10 : null,
}
const now = Math.floor(Date.now() / 1000)
const jobs = {
  jobs: [{ id: 'sonic', name: 'Sonic analysis', state: 'running', done: 120, left: 380, current: 'Muse · Uprising', eta_seconds: 900, controls: ['pause'] }],
  playing: [],
  finished: [{ id: 'analysis', name: 'Reading files', outcome: 'done', done: 12, left: 0, started_at: now - 300, ended_at: now - 240 }],
}
let switches = ['sonic', 'markers', 'loudness', 'analysis', 'optimize'].map((id) => ({ id, enabled: true }))
let settings: Settings = { dataDir: null, share: true, startAtLogin: true, startServer: true, autoUpdate: true, port: 8730, hardwareAcceleration: true, maxTranscodes: null }
const log = [
  { timestamp: '2026-12-07T15:31:10.001Z', level: 'INFO', fields: { message: 'listening', address: '0.0.0.0:8730' } },
  { timestamp: '2026-12-07T15:31:11.123Z', level: 'WARN', fields: { message: 'slow disk', path: '/Volumes/Media' } },
  { timestamp: '2026-12-07T15:31:12.500Z', level: 'ERROR', fields: { message: 'scan failed', library: 'Movies' } },
]
  .map((l) => JSON.stringify(l))
  .join('\n')

mockIPC(
  (cmd, args) => {
    switch (cmd) {
      case 'state':
        return snapshot
      case 'update_ready':
        return query.get('update')
      case 'check_update':
        return new Promise((done) => setTimeout(() => done(query.get('newer')), 800))
      case 'plugin:app|version':
        return '0.4.0'
      case 'settings_get':
        return { setUp: !query.has('setup'), settings, dataDir: settings.dataDir ?? '/Users/you/Library/Application Support/Lithium', defaultDataDir: '/Users/you/Library/Application Support/Lithium' }
      case 'settings_set':
        settings = (args as { settings: Settings }).settings
        return { restartNeeded: true }
      case 'log_tail':
        return log
      case 'server_api': {
        const { method, path, body } = args as { method: string; path: string; body: { id: string; enabled: boolean } | null }
        if (path.startsWith('/manager/activity')) return jobs
        if (path === '/manager/jobs' && method === 'PUT') switches = switches.map((s) => (s.id === body?.id ? body : s))
        return path === '/manager/jobs' ? switches : null
      }
      default:
        return null
    }
  },
  { shouldMockEvents: true },
)
