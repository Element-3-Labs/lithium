import { describe, expect, it } from 'vitest'
import { findOnThisComputer, THIS_COMPUTER } from './servers'

describe('findOnThisComputer', () => {
  it('offers the server that answers on this computer', async () => {
    const server = { key: 'k', name: 'Home', needsSetup: false, household: null }
    expect(await findOnThisComputer(async () => server)).toEqual({ url: THIS_COMPUTER, ...server })
  })

  it('offers nothing when no server answers', async () => {
    expect(await findOnThisComputer(() => Promise.reject(new Error('No Lithium server answers at that address.')))).toBeNull()
  })
})
