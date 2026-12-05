import { describe, expect, it } from 'vitest'
import { defaultFates, type Person } from './household'

const person = (uid: string, name: string, role: Person['role'] = 'person'): Person => ({ uid, name, role, max_age: null, has_pin: false, libraries: {} })

describe('defaultFates', () => {
  it('keeps a profile as the home profile of the same name, each once, else adds it', () => {
    const mine = [person('o', 'Edgar', 'owner'), person('k', 'Kid'), person('e1', 'Élise'), person('e2', 'elise')]
    const home = [person('O', 'Edgar', 'owner'), person('S', 'Sam'), person('E', 'Elise ')]
    expect(defaultFates(mine, home)).toEqual({
      // Owners and admins aren't profiles to merge into.
      o: { kind: 'new' },
      k: { kind: 'new' },
      // Case, accents and spaces don't matter; the second "elise" finds Elise taken.
      e1: { kind: 'same', uid: 'E' },
      e2: { kind: 'new' },
    })
  })
})
