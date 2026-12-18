import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { monitorChanges } from './monitoring'
import { type Picked, pickedKey, selectionActions } from './selection'
import { watchStates } from './watchState'

let next = 1
const pick = (kind: string, more: Partial<Schemas['Item']> = {}, server = 'a'): Picked => ({
  server,
  item: { id: next++, kind, title: kind, watched: false, position: 0, can_download: true, monitored: null, ...more } as Schemas['Item'],
})
const admin = { isAdmin: () => true, offline: false }
const user = { isAdmin: () => false, offline: false }

describe('selectionActions', () => {
  it('offers nothing for nothing picked', () => {
    expect(selectionActions([], admin)).toEqual([])
  })

  it('plays and queues music, adds it to a playlist, monitors artists that aren’t yet', () => {
    const artists = [pick('artist', { monitored: false }), pick('artist', { monitored: false })]
    expect(selectionActions(artists, admin)).toEqual(['play', 'next', 'queue', 'playlist', 'monitor'])
  })

  it('offers Monitor and Unmonitor for a mix, and follows changes made since', () => {
    const on = pick('artist', { monitored: true })
    const off = pick('artist', { monitored: false })
    expect(selectionActions([on, off], admin)).toEqual(expect.arrayContaining(['monitor', 'unmonitor']))
    monitorChanges.set({ [`a:${off.item.id}`]: true })
    expect(selectionActions([on, off], admin)).not.toContain('monitor')
    monitorChanges.set({})
  })

  it('gives films their own actions: Favorites, watched marks, and the admin’s', () => {
    const films = [pick('movie', { monitored: false }), pick('movie', { watched: true, monitored: true })]
    expect(selectionActions(films, admin)).toEqual(['playlist', 'favorites', 'later', 'watched', 'unwatched', 'monitor', 'unmonitor', 'refresh', 'fix'])
  })

  it('offers Move to admins, on one server, when there is somewhere to move them', () => {
    const films = [pick('movie'), pick('movie')]
    const canMove = () => true
    expect(selectionActions(films, { ...admin, canMove })).toContain('move')
    expect(selectionActions(films, { ...admin, canMove: () => false })).not.toContain('move')
    expect(selectionActions(films, { ...user, canMove })).not.toContain('move')
    expect(selectionActions([pick('movie'), pick('movie', {}, 'b')], { ...admin, canMove })).not.toContain('move')
  })

  it('keeps the admin’s actions from someone who doesn’t run the server', () => {
    const films = [pick('movie'), pick('movie')]
    expect(selectionActions(films, user)).toEqual(['playlist', 'favorites', 'later', 'watched'])
  })

  it('only offers what fits every item: music and films have no common action but offline', () => {
    const mixed = [pick('album'), pick('movie')]
    expect(selectionActions(mixed, admin)).toEqual([])
    expect(selectionActions(mixed, { ...admin, offline: true })).toEqual(['offline'])
  })

  it('adds to a playlist only from one server', () => {
    expect(selectionActions([pick('movie', {}, 'a'), pick('movie', {}, 'b')], user)).toEqual(['watched'])
  })

  it('follows watched marks made since the list was loaded', () => {
    const film = pick('movie')
    watchStates.set({ [pickedKey(film)]: { watched: true, position: 0, unwatched_count: null } })
    expect(selectionActions([film], user)).toEqual(['playlist', 'favorites', 'later', 'unwatched'])
  })
})
