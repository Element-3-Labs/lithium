import { describe, expect, it } from 'vitest'
import { NOTIFICATIONS, notificationGroups } from '../src/notifications'

const kind = (key: string, admin: boolean) => ({ key, admin, enabled: true, default: true })

describe('notification settings', () => {
  it('lists the admins’ notifications only to admins', () => {
    const kinds = [kind('request.available', false), kind('request.new', true)]
    expect(notificationGroups(kinds, false)).toEqual({ everyone: [kinds[0]], admins: [] })
    expect(notificationGroups(kinds, true).admins).toEqual([kinds[1]])
  })

  it('has words for every notification', () => {
    expect(Object.keys(NOTIFICATIONS)).toHaveLength(10)
  })
})
