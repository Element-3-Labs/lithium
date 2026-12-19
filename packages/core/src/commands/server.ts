import type { Schemas } from '@lithium/api-client'
import { unwrap } from '../api'
import { formatBytes, formatEta, formatRuntime, formatSpeed, plural } from '../format'
import { wantedLine } from '../wanted'
import { wantedCandidates } from './titles'
import type { CatalogServer, Command, Ctx } from './types'

/** How often live lists (downloads, jobs, stats) are asked again while shown. */
export const LIVE_MS = 3000

/** For each server the person administers: its downloads, requests, jobs, stats, libraries and wanted list. */
export function serverCommands(ctx: Ctx): Command[] {
  return ctx.servers.filter((s) => s.admin).flatMap((server) => {
    const group = ctx.servers.length > 1 ? server.name : 'Server'
    return [downloads(server), requests(server), jobs(server), stats(server), libraries(server), wanted(server)].map((c) => ({ ...c, group, id: `${server.key}:${c.id}` }))
  })
}

/** One kind of server command (`downloads`, `requests`…) of every administered server, opened: what Raycast's own commands show. */
export async function openAll(ctx: Ctx, id: string, query = ''): Promise<Command[]> {
  const several = ctx.servers.filter((s) => s.admin).length > 1
  const lists = await Promise.all(
    serverCommands(ctx)
      .filter((c) => c.id.endsWith(`:${id}`))
      .map(async (c) => (await c.open!(query)).map((row) => ({ ...row, group: several ? `${row.group} · ${c.group}` : row.group }))),
  )
  return lists.flat()
}

const pct = (n: number) => `${Math.round(n * 100)}%`
/** "3 days", "5 h 12 min", "4 min". */
const uptime = (seconds: number) => (seconds >= 86_400 ? plural(Math.floor(seconds / 86_400), 'day') : formatRuntime(Math.max(1, Math.round(seconds / 60))))
/** A speed, "0 B/s" when idle (gauges always show one). */
const speed = (bytesPerSecond: number) => formatSpeed(bytesPerSecond) || '0 B/s'
const ok = (message: string) => async (request: Promise<{ data?: unknown; error?: unknown; response: Response }>) => (await unwrap(request), message)

function downloads(server: CatalogServer): Command {
  const api = server.api
  const id = (d: { id: number }) => ({ params: { path: { id: d.id } } })
  return {
    id: 'downloads',
    group: '',
    label: 'Downloads',
    icon: 'download',
    live: LIVE_MS,
    open: async () => {
      const { downloads: list } = await unwrap(api.GET('/api/v1/downloads'))
      const finished = list.some((d) => d.state === 'completed' || d.state === 'seeding')
      const all: Command[] = list.length
        ? [
            { id: 'pause-all', group: 'All downloads', label: 'Pause all', icon: 'pause', run: () => ok('Paused all downloads')(api.POST('/api/v1/downloads/pause-all')) },
            { id: 'resume-all', group: 'All downloads', label: 'Resume all', icon: 'play', run: () => ok('Resumed all downloads')(api.POST('/api/v1/downloads/resume-all')) },
            ...(finished ? [{ id: 'remove-finished', group: 'All downloads', label: 'Remove finished', icon: 'remove' as const, run: () => ok('Removed finished downloads')(api.POST('/api/v1/downloads/remove-finished')) }] : []),
          ]
        : []
      return [
        ...list.map((d): Command => {
          const label = d.wanted_title ?? d.name
          const running = d.state === 'downloading'
          const paused = d.state === 'paused'
          return {
            id: `download:${d.id}`,
            group: 'Downloads',
            label,
            hint: d.error ?? d.import_error ?? (d.queue_place ? `Waiting · ${d.queue_place} in line` : stateName(d.state)),
            detail: running ? [pct(d.progress), formatSpeed(d.download_speed), d.eta_seconds != null ? formatEta(d.eta_seconds) : null].filter(Boolean).join(' · ') : d.progress < 1 ? pct(d.progress) : undefined,
            progress: d.progress,
            icon: 'download',
            poster: { server: server.key, url: d.poster_url ?? null },
            open: async () => [
              paused
                ? { id: 'resume', group: label, label: 'Resume', icon: 'play', run: () => ok(`Resumed ${label}`)(api.POST('/api/v1/downloads/{id}/resume', id(d))) }
                : { id: 'pause', group: label, label: 'Pause', icon: 'pause', run: () => ok(`Paused ${label}`)(api.POST('/api/v1/downloads/{id}/pause', id(d))) },
              ...(d.queue_position != null && d.queue_position > 0
                ? [{ id: 'top', group: label, label: 'Move to top', icon: 'top' as const, run: () => ok(`${label} is next`)(api.PUT('/api/v1/downloads/{id}/position', { ...id(d), body: { position: 0 } })) }]
                : []),
              ...(d.import_error ? [{ id: 'import', group: label, label: 'Try the import again', icon: 'refresh' as const, run: () => ok(`Importing ${label}`)(api.POST('/api/v1/downloads/{id}/import', id(d))) }] : []),
              { id: 'remove', group: label, label: 'Remove', icon: 'remove', run: () => ok(`Removed ${label}`)(api.DELETE('/api/v1/downloads/{id}', { params: { path: { id: d.id }, query: { delete_files: false } } })) },
              {
                id: 'remove-files',
                group: label,
                label: 'Remove with its files',
                icon: 'remove',
                danger: true,
                confirm: `Remove ${label} and delete its files?`,
                run: () => ok(`Removed ${label} and its files`)(api.DELETE('/api/v1/downloads/{id}', { params: { path: { id: d.id }, query: { delete_files: true } } })),
              },
            ],
          }
        }),
        ...all,
      ]
    },
  }
}

const STATES: Record<string, string> = { queued: 'Waiting', downloading: 'Downloading', seeding: 'Seeding', paused: 'Paused', completed: 'Done', failed: 'Failed' }
const stateName = (state: string) => STATES[state] ?? state

function requests(server: CatalogServer): Command {
  const api = server.api
  return {
    id: 'requests',
    group: '',
    label: 'Requests',
    icon: 'request',
    open: async () => {
      const list = await unwrap(api.GET('/api/v1/requests', { params: { query: { scope: 'all', status: 'pending' } } }))
      return list.map((r): Command => {
        const label = `${r.title}${r.year ? ` (${r.year})` : ''}`
        const path = { params: { path: { id: r.id } } }
        const refuse = (reason?: string) => ok(`Refused ${r.title}`)(api.POST('/api/v1/requests/{id}/refuse', { ...path, body: { reason: reason?.trim() || null } }))
        return {
          id: `request:${r.id}`,
          group: 'Waiting for you',
          label,
          hint: [r.user_name, r.kind === 'movie' ? 'Movie' : r.kind === 'show' ? 'Show' : 'Album'].join(' · '),
          detail: r.message ?? undefined,
          icon: 'request',
          poster: { server: server.key, url: r.poster_url ?? null },
          open: async () => [
            { id: 'accept', group: label, label: 'Accept', icon: 'check', run: () => ok(`Accepted ${r.title}`)(api.POST('/api/v1/requests/{id}/accept', { ...path, body: {} })) },
            { id: 'refuse', group: label, label: 'Refuse', icon: 'refuse', run: () => refuse() },
            { id: 'refuse-why', group: label, label: 'Refuse with a reason…', icon: 'refuse', ask: { label: 'Why', placeholder: `Tell ${r.user_name} why` }, run: (reason) => refuse(reason?.slice(0, 500)) },
          ],
        }
      })
    },
  }
}

function jobs(server: CatalogServer): Command {
  const api = server.api
  return {
    id: 'jobs',
    group: '',
    label: 'Jobs',
    icon: 'jobs',
    live: LIVE_MS,
    open: async () => {
      const list = await unwrap(api.GET('/api/v1/activity'))
      return [
        ...list.jobs.map((j): Command => {
          const path = { params: { path: { job: j.id } } }
          const paused = j.state === 'paused'
          const controls: Command[] = [
            ...(j.controls.includes('pause')
              ? [
                  paused
                    ? { id: 'resume', group: j.name, label: 'Resume', icon: 'play' as const, run: () => ok(`Resumed ${j.name}`)(api.POST('/api/v1/activity/{job}/resume', path)) }
                    : { id: 'pause', group: j.name, label: 'Pause', icon: 'pause' as const, run: () => ok(`Paused ${j.name}`)(api.POST('/api/v1/activity/{job}/pause', path)) },
                ]
              : []),
            ...(j.controls.includes('cancel') ? [{ id: 'cancel', group: j.name, label: 'Cancel', icon: 'stop' as const, danger: true, run: () => ok(`Cancelled ${j.name}`)(api.POST('/api/v1/activity/{job}/cancel', path)) }] : []),
          ]
          return {
            id: `job:${j.id}`,
            group: 'Running',
            label: j.name,
            hint: j.state === 'waiting' && j.behind ? `After ${j.behind}` : (j.current ?? jobState(j.state)),
            detail: [`${j.left} left`, j.eta_seconds != null ? formatEta(j.eta_seconds) : null].filter(Boolean).join(' · '),
            icon: 'jobs',
            open: controls.length ? async () => controls : undefined,
          }
        }),
        ...list.finished.slice(0, 10).map(
          (f): Command => ({ id: `finished:${f.id}:${f.ended_at}`, group: 'Finished', label: f.name, hint: f.outcome, detail: plural(f.done, 'item'), icon: 'check' }),
        ),
      ]
    },
  }
}

const JOB_STATES: Record<string, string> = { running: 'Running', waiting: 'Waiting', paused: 'Paused', stalled: 'Stalled' }
const jobState = (state: string) => JOB_STATES[state] ?? state

function stats(server: CatalogServer): Command {
  const api = server.api
  // The disks change slowly and cost more to read: asked once per opening.
  let disks: Promise<Schemas['Disk'][]> | undefined
  return {
    id: 'stats',
    group: '',
    label: 'Server stats',
    icon: 'gauge',
    live: LIVE_MS,
    open: async () => {
      disks ??= unwrap(api.GET('/api/v1/stats')).then(
        (s) => s.disks,
        () => [],
      )
      const [s, found] = await Promise.all([unwrap(api.GET('/api/v1/stats/system')), disks])
      const row = (id: string, label: string, detail: string, progress?: number): Command => ({ id, group: 'Now', label, detail, progress, icon: 'gauge' })
      return [
        row('cpu', 'CPU', `${Math.round(s.cpu.server_percent)}% Lithium · ${Math.round(s.cpu.machine_percent)}% in all`, s.cpu.machine_percent / 100),
        row('memory', 'Memory', `${formatBytes(s.memory.server)} Lithium · ${formatBytes(s.memory.used)} of ${formatBytes(s.memory.total)}`, s.memory.total ? s.memory.used / s.memory.total : undefined),
        row('network', 'Network', `↓ ${speed(s.network.received_per_second)} · ↑ ${speed(s.network.sent_per_second)}`),
        row('torrents', 'Downloads', `↓ ${speed(s.torrents.download_per_second)} · ↑ ${speed(s.torrents.upload_per_second)} · ${s.torrents.downloading} downloading · ${s.torrents.seeding} seeding`),
        row('playing', 'Playing', `${plural(s.playing.sessions, 'stream')} · ${s.playing.transcoding} transcoding`),
        ...found.map((d, i) => row(`disk:${i}`, `Disk ${d.folders[0] ?? i + 1}`, `${formatBytes(d.available)} free of ${formatBytes(d.total)}`, d.total ? 1 - d.available / d.total : undefined)),
        { id: 'counts', group: 'Server', label: 'Waiting', detail: `${plural(s.counts.requests_pending, 'request')} · ${s.counts.wanted} wanted · ${s.counts.downloads_active} downloading`, icon: 'request' },
        { id: 'people', group: 'Server', label: 'People', detail: `${plural(s.counts.users, 'person', 'people')} · ${plural(s.counts.friends, 'friend')} · ${plural(s.counts.libraries, 'library', 'libraries')}`, icon: 'library' },
        { id: 'uptime', group: 'Server', label: 'Running for', detail: `${uptime(s.uptime_seconds)} · version ${s.version}`, icon: 'gauge' },
      ]
    },
  }
}

function libraries(server: CatalogServer): Command {
  const api = server.api
  const refresh = (mode: 'missing' | 'replace', library?: Schemas['Library']) =>
    library
      ? api.POST('/api/v1/libraries/{id}/metadata/refresh', { params: { path: { id: library.id }, query: { mode } } })
      : api.POST('/api/v1/metadata/refresh', { params: { query: { mode } } })
  const actions = (name: string, library: Schemas['Library'] | undefined, all: Schemas['Library'][]): Command[] => [
    {
      id: 'scan',
      group: name,
      label: 'Scan for new files',
      icon: 'refresh',
      run: async () => {
        const which = library ? [library] : all.filter((l) => l.source !== 'indexers')
        await Promise.all(which.map((l) => unwrap(api.POST('/api/v1/libraries/{id}/scan', { params: { path: { id: l.id } } }))))
        return library ? `Scanning ${library.name}` : `Scanning ${plural(which.length, 'library', 'libraries')}`
      },
    },
    { id: 'missing', group: name, label: 'Fill in missing info', icon: 'refresh', run: () => ok(`Filling in ${name}`)(refresh('missing', library)) },
    { id: 'replace', group: name, label: 'Replace all info', icon: 'refresh', danger: true, confirm: `Fetch all the info of ${name} again, replacing what’s there?`, run: () => ok(`Refreshing ${name}`)(refresh('replace', library)) },
  ]
  return {
    id: 'libraries',
    group: '',
    label: 'Libraries',
    icon: 'library',
    open: async () => {
      const list = await unwrap(api.GET('/api/v1/libraries'))
      return [
        ...list.map(
          (l): Command => ({
            id: `library:${l.id}`,
            group: 'Libraries',
            label: l.name,
            hint: l.scanning ? 'Scanning' : plural(l.stats.item_count, 'title'),
            icon: 'library',
            open: async () => actions(l.name, l, list),
          }),
        ),
        ...(list.length > 1 ? [{ id: 'all', group: 'Libraries', label: 'All libraries', icon: 'library' as const, open: async () => actions('All libraries', undefined, list) }] : []),
      ]
    },
  }
}

function wanted(server: CatalogServer): Command {
  return {
    id: 'wanted',
    group: '',
    label: 'Wanted',
    hint: 'Type to add a title',
    icon: 'wanted',
    searches: true,
    open: async (query) => {
      if (query.trim().length >= 2) return wantedCandidates(server, query.trim())
      const list = await unwrap(server.api.GET('/api/v1/wanted'))
      return list.map(
        (w): Command => ({
          id: `wanted:${w.id}`,
          group: 'Wanted',
          label: `${w.title}${w.year ? ` (${w.year})` : ''}`,
          hint: [w.kind === 'movie' ? 'Movie' : w.kind === 'show' ? 'Show' : 'Album', w.artist].filter(Boolean).join(' · '),
          detail: w.kind === 'show' && w.missing ? `${plural(w.missing, 'episode')} missing` : wantedLine({ status: w.status, monitored: w.monitor !== 'none', download: w.download }, w.library_name),
          icon: 'wanted',
          poster: { server: server.key, url: w.poster_url ?? null },
        }),
      )
    },
  }
}

