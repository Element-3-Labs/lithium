import { afterEach, describe, expect, it, vi } from 'vitest'
import { type Blob, type Shared, type Vault, household, newKey, sealBlob, unlockBlob, unseal, unlocked, write } from '../src/lib/household'

const ROUNDS = 1000 // the real 600k is slow in tests
const shared: Shared = { id: 'h', name: 'Home', master: 'm', people: [], servers: [{ key: 'm', url: 'http://master', name: 'Master', install: 'lih_install' }] }
const vault: Vault = { manage: { m: { owner: 'lih_manage' } }, pins: { kid: '1234' }, pending: [] }

describe('the sealed household', () => {
  it('opens with an owner or admin password, and with nothing else', async () => {
    const keys = { household: newKey(), vault: newKey() }
    const blob = await sealBlob(keys, shared, vault, [{ uid: 'owner', password: 'secret one' }, { uid: 'admin', password: 'secret two' }], ROUNDS)
    expect(JSON.stringify(blob)).not.toContain('1234')
    const admin = await unlockBlob(blob, 'secret two', ROUNDS)
    expect(admin.uid).toBe('admin')
    expect(await unseal<Vault>(admin.keys.vault, blob.vault)).toEqual(vault)
    await expect(unlockBlob(blob, 'guess', ROUNDS)).rejects.toThrow()
    // The household key opens the people and servers, not the vault.
    expect(await unseal<Shared>(keys.household, blob.shared)).toEqual(shared)
    await expect(unseal(keys.household, blob.vault)).rejects.toThrow()
  })
})

describe('writing to the master', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    household.set(null)
    unlocked.set(null)
  })

  it('applies the change again on top of what another install wrote first', async () => {
    const keys = { household: newKey(), vault: newKey() }
    const sealed = async (s: Shared): Promise<Blob> => ({ ...(await sealBlob(keys, s, vault, [], ROUNDS)) })
    let stored = { version: 3, config: JSON.stringify(await sealed(shared)) }
    let conflicts = 1
    vi.stubGlobal('fetch', async (request: Request) => {
      if (request.method === 'GET') return Response.json(stored)
      const body = (await request.json()) as { base_version: number; config: string }
      if (conflicts-- > 0) {
        // Another install renamed the household meanwhile.
        stored = { version: 4, config: JSON.stringify(await sealed({ ...shared, name: 'Renamed' })) }
        return Response.json({ detail: 'changed' }, { status: 409 })
      }
      if (body.base_version !== stored.version) return Response.json({}, { status: 409 })
      stored = { version: stored.version + 1, config: body.config }
      return Response.json(stored)
    })
    household.set({ household: keys.household, version: 3, shared, current: null })
    unlocked.set({ uid: 'owner', keys, vault })
    await write((s) => {
      s.people.push({ uid: 'kid', name: 'Kid', role: 'person', max_age: 10, has_pin: true, libraries: {} })
    })
    const saved = await unseal<Shared>(keys.household, (JSON.parse(stored.config) as Blob).shared)
    expect(saved.name).toBe('Renamed')
    expect(saved.people.map((p) => p.name)).toEqual(['Kid'])
    expect(household.get()?.version).toBe(5)
  })
})
