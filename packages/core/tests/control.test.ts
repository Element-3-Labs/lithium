import { describe, expect, it } from 'vitest'
import { mergeReport, type OpenApp, playingOf, tooOld } from '../src/commands/control'

const app = (id: number, report: unknown = null): OpenApp => ({ id, device: `App ${id}`, mine: true, person: 'Ann', report, this_app: false, user_id: 1 })

describe('remote control', () => {
  it('follows reports: replaced, gone, or an app to fetch', () => {
    const apps = [app(1), app(2)]
    expect(mergeReport(apps, { id: 2, report: { page: '/' } }).apps[1]!.report).toEqual({ page: '/' })
    expect(mergeReport(apps, { id: 1, report: null }).apps.map((a) => a.id)).toEqual([2])
    expect(mergeReport(apps, { id: 3, report: { page: '/' } })).toEqual({ apps, unknown: true })
  })

  it('tells apps too old to control', () => {
    expect(tooOld(app(1, { now_playing: 'Sintel' }))).toBe(true)
    expect(tooOld(app(1, { now_playing: 'Sintel', playing: { title: 'Sintel' } }))).toBe(false)
    expect(playingOf(app(1))).toBeNull()
  })
})
