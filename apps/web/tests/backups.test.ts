import { describe, expect, it } from 'vitest'
import { backupDate, partBytes, scheduleText, whenText, whereText } from '@/lib/backups'

describe('backups', () => {
  it('says the schedule in words', () => {
    expect(scheduleText({ every: 'daily', weekday: 0, hour: 3 })).toBe('Every day at 03:00')
    expect(scheduleText({ every: 'weekly', weekday: 2, hour: 23 })).toBe('Every Wednesday at 23:00')
    expect(scheduleText({ every: 'off', weekday: 0, hour: 3 })).toBe('Off')
  })

  it('says when the next one runs', () => {
    const now = new Date(2026, 11, 7, 12, 0) // Monday 7 Dec
    expect(whenText('2026-12-07T23:00:00', now)).toBe('today at 23:00')
    expect(whenText('2026-12-08T03:00:00', now)).toBe('tomorrow at 03:00')
    expect(whenText('2026-12-09T03:00:00', now)).toBe('Wednesday at 03:00')
    expect(whenText('2026-12-20T03:00:00', now)).toBe('20 Dec at 03:00')
  })

  it('says where backups go without the full path', () => {
    const data = '/var/lib/lithium/backups'
    expect(whereText({ kind: 'folder', path: data }, data)).toBe('The server’s data folder')
    expect(whereText({ kind: 'folder', path: 'smb://nas/backup/lithium' }, data)).toBe('nas · backup / lithium (network share)')
    expect(whereText({ kind: 'folder', path: '/Volumes/Backup/Lithium' }, data)).toBe('Backup / Lithium')
    expect(whereText({ kind: 's3', endpoint: 'https://s3.eu-central-1.amazonaws.com', bucket: 'home', key_id: 'k' }, data)).toBe('home on s3.eu-central-1.amazonaws.com')
    expect(whereText({ kind: 'webdav', url: 'https://cloud.example.com:8443/dav/lithium' }, data)).toBe('WebDAV on cloud.example.com')
    expect(whereText({ kind: 'sftp', host: 'nas.local', user: 'me', path: '/backups' }, data)).toBe('SFTP on nas.local')
  })

  it('finds part sizes and backup dates', () => {
    const sizes = [{ name: 'images', bytes: 500 }, { name: 'database', bytes: 9 }]
    expect(partBytes(sizes, 'artwork')).toBe(500)
    expect(partBytes(sizes, 'thumbnails')).toBe(0)
    expect(partBytes(sizes, 'history')).toBeNull()
    expect(backupDate({ name: 'lithium-backup-den-5f1c2a9e-2026-12-07-030005.zip' })?.toISOString()).toBe('2026-12-07T03:00:05.000Z')
    expect(backupDate({ name: 'other.zip', modified: '2026-01-01T00:00:00Z' })?.toISOString()).toBe('2026-01-01T00:00:00.000Z')
  })
})
