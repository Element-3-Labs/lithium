import type { Schemas } from '@lithium/api-client'
import { type ApiClient, createClient, unwrap } from '@lithium/core'
import { useEffect } from 'react'
import { deviceName } from './connection'
import { isOwnServer, shareServer } from './desktop'
import { useEvents } from './events'
import { flushProgress } from './offline/progress'
import { putServer, removeServer, servers } from './servers'
import { createStore } from './store'

/**
 * The household: the people who share this device's Lithium (an owner, admins, family), each with
 * their own account on each server. Its config lives on one server, its master, sealed: people and
 * servers with the household key every install keeps; the vault (manage tokens, PINs) with a key
 * only the owner's and admins' passwords unwrap.
 */

export type Role = 'owner' | 'admin' | 'person'
export type Person = {
  uid: string
  name: string
  role: Role
  max_age: number | null
  has_pin: boolean
  /** The language they speak and read descriptions in (`fr-FR`); null: their device's; missing: left as they set it. */
  language?: string | null
  /** By server key: the libraries they see there; a server missing here isn't theirs. Owners and admins see all. */
  libraries: Record<string, number[]>
}
export type HouseholdServer = { key: string; url: string; name: string; install: string }
export type Shared = { id: string; name: string; master: string; people: Person[]; servers: HouseholdServer[] }
export type Vault = {
  /** By server key, then the person who linked it: manage tokens. */
  manage: Record<string, Record<string, string>>
  pins: Record<string, string>
  /** Servers some people changes haven't reached yet. */
  pending: string[]
}
type Sealed = { iv: string; data: string }
type Keys = { household: string; vault: string }
export type Blob = { v: 1; shared: Sealed; vault: Sealed; keys: { uid: string; salt: string; sealed: Sealed }[] }

/** What this install keeps: the household key, its copy of the shared part, and who is in. */
export type Local = { household: string; version: number; shared: Shared; current: string | null }

// ---------- sealing ----------

const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const aes = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])

export async function seal(raw: string, value: unknown): Promise<Sealed> {
  const iv = random(12)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(unb64(raw)), new TextEncoder().encode(JSON.stringify(value)))
  return { iv: b64(iv), data: b64(data) }
}

/** Throws when `raw` isn't the key it was sealed with. */
export async function unseal<T>(raw: string, sealed: Sealed): Promise<T> {
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv) }, await aes(unb64(raw)), unb64(sealed.data))
  return JSON.parse(new TextDecoder().decode(data)) as T
}

/** A key from a password (PBKDF2-SHA256, 600k rounds), raw base64. */
export async function passwordKey(password: string, salt: string, rounds = 600_000): Promise<string> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: rounds }, base, 256))
}

export const newKey = () => b64(random(32))

/** Seals the household for its master; each owner/admin password in `passwords` unwraps the keys. */
export async function sealBlob(keys: Keys, shared: Shared, vault: Vault, passwords: { uid: string; password: string }[], rounds?: number): Promise<Blob> {
  return {
    v: 1,
    shared: await seal(keys.household, shared),
    vault: await seal(keys.vault, vault),
    keys: await Promise.all(
      passwords.map(async ({ uid, password }) => {
        const salt = b64(random(16))
        return { uid, salt, sealed: await seal(await passwordKey(password, salt, rounds), keys) }
      }),
    ),
  }
}

/** The keys a password unwraps, and whose they are; throws when it unwraps none. */
export async function unlockBlob(blob: Blob, password: string, rounds?: number): Promise<{ uid: string; keys: Keys }> {
  for (const entry of blob.keys) {
    try {
      return { uid: entry.uid, keys: await unseal<Keys>(await passwordKey(password, entry.salt, rounds), entry.sealed) }
    } catch {
      // Not this person's password.
    }
  }
  throw new Error('That password doesn’t open this household.')
}

// ---------- this install's copy ----------

const STORE = 'lithium-household'
function load(): Local | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Local | null
    return value?.shared?.id ? value : null
  } catch {
    return null
  }
}
/** This install's household; `null` without one (the device signs in per server, as before). */
export const household = createStore<Local | null>(load())
household.subscribe(() => {
  try {
    const value = household.get()
    if (value) localStorage.setItem(STORE, JSON.stringify(value))
    else localStorage.removeItem(STORE)
  } catch {
    // Private mode: the household lasts until the page closes.
  }
})

/** While an owner or admin manages: the keys and vault their password unwrapped (never stored). */
export const unlocked = createStore<{ uid: string; keys: Keys; vault: Vault } | null>(null)

const client = (server: HouseholdServer, token: string): ApiClient => createClient(server.url, token)
const master = (shared: Shared) => shared.servers.find((s) => s.key === shared.master)
const anyManage = (vault: Vault, key: string) => Object.values(vault.manage[key] ?? {})[0]
/** A computer's own server, not shared on the network, is only reached from that computer: other devices leave it out. */
const reachableHere = (server: HouseholdServer) => !isOwnServer(server.url) || servers.get().some((s) => s.key === server.key)

async function readBlob(shared: Shared, token?: string): Promise<{ version: number; blob: Blob | null }> {
  const server = master(shared)
  if (!server) throw new Error('The household’s master server is missing.')
  const config = await unwrap(client(server, token ?? server.install).GET('/api/v1/household/config'), false)
  return { version: config.version, blob: config.config ? (JSON.parse(config.config) as Blob) : null }
}

/** Fetches the master's copy and applies it (on start, when it changes, and now and then). */
export async function sync(): Promise<void> {
  const local = household.get()
  if (!local) return
  const { version, blob } = await readBlob(local.shared)
  if (!blob || version === local.version) return
  const shared = await unseal<Shared>(local.household, blob.shared)
  household.set({ ...local, version, shared })
  for (const server of shared.servers) if (!servers.get().some((s) => s.key === server.key) && reachableHere(server)) putServer({ key: server.key, url: server.url, name: server.name, token: null, user: null })
}

/**
 * Writes the household to its master (the owner or an admin, unlocked), retrying on top of a
 * newer copy when another install wrote first: `change` is applied again to what's there.
 */
export async function write(change: (shared: Shared, vault: Vault) => void | Promise<void>): Promise<void> {
  const local = household.get()
  const open = unlocked.get()
  if (!local || !open) throw new Error('Unlock the household with an owner or admin password first.')
  const server = master(local.shared)!
  const token = anyManage(open.vault, server.key)
  if (!token) throw new Error('This password can’t change the household.')
  for (let attempt = 0; attempt < 3; attempt++) {
    const { version, blob } = await readBlob(local.shared, token)
    const shared = blob ? await unseal<Shared>(open.keys.household, blob.shared) : structuredClone(local.shared)
    const vault = blob ? await unseal<Vault>(open.keys.vault, blob.vault) : structuredClone(open.vault)
    await change(shared, vault)
    const next: Blob = { v: 1, shared: await seal(open.keys.household, shared), vault: await seal(open.keys.vault, vault), keys: blob?.keys ?? [] }
    const { response } = await client(server, token).PUT('/api/v1/household/config', { body: { base_version: version, config: JSON.stringify(next) } })
    if (response.ok) {
      household.set({ ...household.get()!, version: version + 1, shared })
      unlocked.set({ ...open, vault })
      return
    }
    if (response.status !== 409) throw new Error('The master server refused the change.')
  }
  throw new Error('The household keeps changing elsewhere: try again.')
}

// ---------- entering a profile ----------

type Session = Schemas['Session']
/** What this device keeps for whoever is in: each person finds their own again. */
const PER_PERSON = ['lithium-queue', 'lithium-last-page']

/**
 * Opens `uid`'s session on every server of theirs: with their PIN, or (owners and admins) with
 * the manage token their password unlocked. Throws `wrong` on a refused PIN.
 */
export async function enter(uid: string, pin?: string): Promise<void> {
  const local = household.get()
  if (!local) return
  const person = local.shared.people.find((p) => p.uid === uid)
  if (!person) throw new Error('No such person.')
  const open = unlocked.get()
  const opened: [HouseholdServer, Session][] = []
  for (const server of local.shared.servers.filter(reachableHere)) {
    const own = open?.uid === uid ? open.vault.manage[server.key]?.[uid] : undefined
    if (person.role === 'person' && !person.libraries[server.key]) continue
    if (person.role !== 'person' && !own) continue
    const { data, response } = await client(server, own ?? server.install).POST('/api/v1/household/people/{uid}/session', {
      params: { path: { uid } },
      body: { pin: pin ?? null, device_name: deviceName() },
    })
    if (response.status === 401) throw new Error('wrong')
    if (response.status === 429) throw new Error('Too many tries: wait a few minutes.')
    if (data) opened.push([server, data])
  }
  // The previous person's plays made offline go out under their name first.
  await flushProgress().catch(() => {})
  // Their queue and last page are put aside, and the new person's come back (the app then reloads).
  for (const key of PER_PERSON) {
    try {
      const mine = localStorage.getItem(key)
      if (local.current) {
        if (mine === null) localStorage.removeItem(`${key} ${local.current}`)
        else localStorage.setItem(`${key} ${local.current}`, mine)
      }
      const theirs = localStorage.getItem(`${key} ${uid}`)
      if (theirs === null) localStorage.removeItem(key)
      else localStorage.setItem(key, theirs)
    } catch {
      // Storage off: nothing was kept anyway.
    }
  }
  // The previous person signs out everywhere, then the new one takes the device.
  for (const server of local.shared.servers) {
    const entry = servers.get().find((s) => s.key === server.key)
    if (entry?.token) await createClient(server.url, entry.token).POST('/api/v1/auth/logout').catch(() => {})
    // Servers that aren't theirs leave the device (the household keeps them for others).
    if (!opened.some(([s]) => s.key === server.key)) removeServer(server.key)
  }
  for (const [server, session] of opened) putServer({ key: server.key, url: server.url, name: server.name, token: session.token, user: session.user })
  household.set({ ...household.get()!, current: uid })
}

/** Unwraps the keys with an owner's or admin's password (from the master's copy). */
export async function unlock(password: string): Promise<void> {
  const local = household.get()
  if (!local) return
  const { blob } = await readBlob(local.shared)
  if (!blob) throw new Error('The master server has no copy of the household.')
  const { uid, keys } = await unlockBlob(blob, password)
  unlocked.set({ uid, keys, vault: await unseal<Vault>(keys.vault, blob.vault) })
}

// ---------- people on the servers ----------

/** Puts `person` on server `key` (or takes them off when it isn't theirs). Owners and admins manage their own account. */
async function pushPerson(shared: Shared, vault: Vault, key: string, person: Person, adopt?: number): Promise<void> {
  const server = shared.servers.find((s) => s.key === key)
  const token = anyManage(vault, key)
  if (!server || !token || person.role !== 'person') return
  const path = { params: { path: { uid: person.uid } } }
  const libraries = person.libraries[key]
  if (!libraries) {
    const { response } = await client(server, token).DELETE('/api/v1/household/people/{uid}', path)
    if (!response.ok && response.status !== 404) throw new Error(`${server.name} refused the change.`)
    return
  }
  await unwrap(
    client(server, token).PUT('/api/v1/household/people/{uid}', {
      ...path,
      body: {
        display_name: person.name,
        max_age: person.max_age,
        pin: vault.pins[person.uid] ?? '',
        library_ids: libraries,
        adopt_user_id: adopt ?? null,
        // shortcut: a retry to an unreachable server re-sends this, overriding a language the person changed since; a per-field "changed" mark would avoid it.
        ...(person.language !== undefined && { spoken_language: person.language ?? '', content_language: person.language ?? '' }),
      },
    }),
    false,
  )
}

/** Pushes people to servers; those that fail are kept pending and tried again on the next change. */
async function pushAll(shared: Shared, vault: Vault, people: Person[], removed: Person[] = []): Promise<string[]> {
  const failed = new Set<string>()
  for (const server of shared.servers) {
    for (const person of [...people, ...removed.map((p) => ({ ...p, libraries: {} }))]) {
      try {
        await pushPerson(shared, vault, server.key, person)
      } catch {
        failed.add(server.key)
      }
    }
  }
  return [...failed]
}

/** Adds or changes a person (unlocked): `pin` a new PIN, `''` none, `undefined` unchanged. */
export async function savePerson(person: Person, pin?: string): Promise<void> {
  let failed: string[] = []
  await write(async (shared, vault) => {
    if (pin !== undefined) {
      if (pin) vault.pins[person.uid] = pin
      else delete vault.pins[person.uid]
    }
    const next = { ...person, has_pin: !!vault.pins[person.uid] }
    shared.people = shared.people.some((p) => p.uid === person.uid) ? shared.people.map((p) => (p.uid === person.uid ? next : p)) : [...shared.people, next]
    const retry = shared.people.filter((p) => p.uid === person.uid || vault.pending.length)
    failed = await pushAll(shared, vault, retry)
    vault.pending = failed
  })
  if (failed.length) throw new Error('Saved, but some servers couldn’t be reached: it will be tried again on the next change.')
}

/** Removes a person from the household and from its servers (their accounts and history stay there). */
export async function removePerson(uid: string): Promise<void> {
  await write(async (shared, vault) => {
    const person = shared.people.find((p) => p.uid === uid)
    if (!person || person.role === 'owner') return
    shared.people = shared.people.filter((p) => p.uid !== uid)
    delete vault.pins[uid]
    vault.pending = await pushAll(shared, vault, [], [person])
  })
}

// ---------- creating and setting up ----------

type Signed = { key: string; url: string; name: string; api: ApiClient; user: Schemas['User'] }

/**
 * Creates the household on this install: the signed-in owner (or admin) becomes its owner on every
 * server they manage, `masterKey`'s server keeps its copy, and the people who watch there join
 * with their accounts (and the accounts of the same name on the other servers).
 */
export async function createHousehold(name: string, masterKey: string, password: string, signed: Signed[]): Promise<void> {
  const first = signed.find((s) => s.key === masterKey)
  if (!first) throw new Error('Pick a server you manage as the master.')
  const id = crypto.randomUUID()
  const owner = crypto.randomUUID()
  const shared: Shared = { id, name: name.trim() || 'Home', master: masterKey, people: [], servers: [] }
  const vault: Vault = { manage: {}, pins: {}, pending: [] }
  for (const s of signed) {
    const { token: manage } = await unwrap(s.api.POST('/api/v1/household/link', { body: { household_id: id, person_uid: owner, name: deviceName() } }))
    const { token: install } = await unwrap(createClient(s.url, manage).POST('/api/v1/household/installs', { body: { name: 'Lithium' } }), false)
    shared.servers.push({ key: s.key, url: s.url, name: s.name, install })
    vault.manage[s.key] = { [owner]: manage }
  }
  // The master's password opens the household.
  const masterInstall = shared.servers.find((s) => s.key === masterKey)!.install
  const check = await createClient(first.url, masterInstall).POST('/api/v1/household/people/{uid}/session', {
    params: { path: { uid: owner } },
    body: { password, device_name: deviceName() },
  })
  if (!check.response.ok) throw new Error('That isn’t your password on the master server.')
  if (check.data) await createClient(first.url, check.data.token).POST('/api/v1/auth/logout')
  shared.people.push({ uid: owner, name: first.user.display_name, role: 'owner', max_age: null, has_pin: false, libraries: {} })

  // The people who watch on the master join with their accounts; on other servers, the account of the same username.
  const users = await unwrap(first.api.GET('/api/v1/users'))
  for (const user of users.filter((u) => u.role === 'user' && u.kind === 'local')) {
    const person: Person = { uid: crypto.randomUUID(), name: user.display_name, role: 'person', max_age: user.max_age ?? null, has_pin: false, libraries: {} }
    for (const s of signed) {
      const there = s.key === masterKey ? user : (await unwrap(s.api.GET('/api/v1/users'))).find((u) => u.role === 'user' && u.kind === 'local' && u.username.toLowerCase() === user.username.toLowerCase())
      if (!there) continue
      const { library_ids } = await unwrap(s.api.GET('/api/v1/users/{id}/libraries', { params: { path: { id: there.id } } }))
      person.libraries[s.key] = library_ids
      try {
        await pushPerson(shared, vault, s.key, person, there.id)
      } catch {
        delete person.libraries[s.key]
      }
    }
    if (Object.keys(person.libraries).length) shared.people.push({ ...person, has_pin: user.has_pin })
  }

  const keys = { household: newKey(), vault: newKey() }
  const blob = await sealBlob(keys, shared, vault, [{ uid: owner, password }])
  const masterServer = shared.servers.find((s) => s.key === masterKey)!
  await unwrap(createClient(masterServer.url, vault.manage[masterKey]![owner]).PUT('/api/v1/household/config', { body: { base_version: 0, config: JSON.stringify(blob) } }), false)
  household.set({ household: keys.household, version: 1, shared, current: owner })
  unlocked.set({ uid: owner, keys, vault })
}

type HomeServer = { key: string; url: string; name: string; household: string | null }

/**
 * Opens a home server's household on this install with its owner's or an admin's password: made
 * there first when it keeps none. Other accounts can't. Nobody is in yet.
 */
async function openHome(server: HomeServer, username: string, password: string): Promise<void> {
  // This device's server from now on, even at an address only this computer reaches.
  if (!servers.get().some((s) => s.key === server.key)) putServer({ key: server.key, url: server.url, name: server.name, token: null, user: null })
  const { data, response } = await createClient(server.url).POST('/api/v1/auth/login', { body: { username, password, device_name: deviceName() } })
  if (!response.ok || !data) throw new Error(response.status === 429 ? 'Too many tries: wait a few minutes.' : 'Wrong username or password.')
  const signed = createClient(server.url, data.token)
  try {
    const user = await unwrap(signed.GET('/api/v1/me'))
    if (user.role === 'user') throw new Error(`Only the owner or an admin of ${server.name || 'this server'} connects a device: ask them to.`)
    if (!server.household) return await createHousehold('Home', server.key, password, [{ key: server.key, url: server.url, name: server.name, api: signed, user }])
    const config = await unwrap(signed.GET('/api/v1/household/config'))
    if (!config.config) throw new Error('This server keeps no household.')
    const blob = JSON.parse(config.config) as Blob
    const { uid, keys } = await unlockBlob(blob, password)
    const shared = await unseal<Shared>(keys.household, blob.shared)
    household.set({ household: keys.household, version: config.version, shared, current: null })
    unlocked.set({ uid, keys, vault: await unseal<Vault>(keys.vault, blob.vault) })
  } finally {
    await signed.POST('/api/v1/auth/logout').catch(() => {})
  }
}

/** Connects this install to a home server (its owner or an admin signs in): they're then in on every server. */
export async function connectHome(server: HomeServer, username: string, password: string): Promise<void> {
  await openHome(server, username, password)
  await enter(unlocked.get()!.uid)
}

/** What becomes of a profile of this computer when its household joins a home one. */
export type Fate = { kind: 'same'; uid: string } | { kind: 'new' } | { kind: 'remove' }

const folded = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim()
    .toLowerCase()

/** Each profile of this computer: the home profile of the same name (each once), else a new person. */
export function defaultFates(mine: Person[], home: Person[]): Record<string, Fate> {
  const taken = new Set<string>()
  return Object.fromEntries(
    mine.map((person): [string, Fate] => {
      const same = home.find((h) => h.role === 'person' && !taken.has(h.uid) && folded(h.name) === folded(person.name))
      if (same) taken.add(same.uid)
      return [person.uid, same ? { kind: 'same', uid: same.uid } : { kind: 'new' }]
    }),
  )
}

/** The home household's people, to choose each profile's fate before joining: this install doesn't change. */
export async function peekHome(server: HomeServer, username: string, password: string): Promise<Person[]> {
  const before = { household: household.get(), unlocked: unlocked.get(), known: servers.get().some((s) => s.key === server.key) }
  try {
    if (!server.household) {
      // Only checks the account may connect: the household is made when joining.
      const { data, response } = await createClient(server.url).POST('/api/v1/auth/login', { body: { username, password, device_name: deviceName() } })
      if (!response.ok || !data) throw new Error(response.status === 429 ? 'Too many tries: wait a few minutes.' : 'Wrong username or password.')
      const signed = createClient(server.url, data.token)
      const user = await unwrap(signed.GET('/api/v1/me')).finally(() => signed.POST('/api/v1/auth/logout').catch(() => {}))
      if (user.role === 'user') throw new Error(`Only the owner or an admin of ${server.name || 'this server'} connects a device: ask them to.`)
      return []
    }
    await openHome(server, username, password)
    return household.get()!.shared.people
  } finally {
    household.set(before.household)
    unlocked.set(before.unlocked)
    if (!before.known) removeServer(server.key)
  }
}

/**
 * This computer's household joins a home one. Its own server becomes one of the home household's
 * servers, its owner the home person who signs in, and each profile the home person chosen, a new
 * person, or removed with its history (`fates`). Kept profiles keep their history here.
 */
export async function joinHome(server: HomeServer, username: string, password: string, fates: Record<string, Fate>, ownSecret: string, share: boolean): Promise<void> {
  const mine = household.get()
  if (!mine) throw new Error('This computer has no household.')
  const before = { household: mine, unlocked: unlocked.get() }
  const here = master(mine.shared)!
  const owner = mine.shared.people.find((p) => p.role === 'owner')!
  let own: { vault: Vault }
  try {
    await unlock(ownSecret)
    own = unlocked.get()!
    await openHome(server, username, password)
  } catch (e) {
    household.set(before.household)
    unlocked.set(before.unlocked)
    throw e
  }
  const ownerManage = own.vault.manage[here.key]?.[owner.uid]
  if (!ownerManage) throw new Error('This computer’s server can’t be changed from here.')
  const home = unlocked.get()!
  // This computer's server leaves its own household; who was who comes back, to be adopted.
  const session = await unwrap(client(here, ownerManage).POST('/api/v1/household/people/{uid}/session', { params: { path: { uid: owner.uid } }, body: { pin: null, device_name: deviceName() } }), false)
  const signed = createClient(here.url, session.token)
  // Shared: the household's other devices reach it by its address on the home network.
  let url = here.url
  if (share) {
    await shareServer(true)
    url = (await unwrap(signed.GET('/api/v1/cast/lan'))).url ?? here.url
  }
  const former = await unwrap(signed.DELETE('/api/v1/household'))
  const accountOf = (uid: string) => former.find((f) => f.uid === uid)?.user_id
  const profiles = mine.shared.people.filter((p) => p.role === 'person')
  for (const person of profiles.filter((p) => fates[p.uid]?.kind === 'remove')) {
    const id = accountOf(person.uid)
    if (id) await unwrap(signed.DELETE('/api/v1/users/{id}', { params: { path: { id } } }))
  }
  // It joins the home household; its owner is the home person who signed in.
  const { token: manage } = await unwrap(signed.POST('/api/v1/household/link', { body: { household_id: household.get()!.shared.id, person_uid: home.uid, name: deviceName() } }))
  const { token: install } = await unwrap(createClient(here.url, manage).POST('/api/v1/household/installs', { body: { name: 'Lithium' } }), false)
  await signed.POST('/api/v1/auth/logout').catch(() => {})
  const uids = new Map(
    profiles.map((p) => {
      const fate = fates[p.uid]
      return [p.uid, fate?.kind === 'same' ? fate.uid : crypto.randomUUID()]
    }),
  )
  await write(async (shared, vault) => {
    shared.servers = [...shared.servers.filter((s) => s.key !== here.key), { key: here.key, url, name: here.name, install }]
    vault.manage[here.key] = { [home.uid]: manage }
    for (const person of profiles) {
      if (fates[person.uid]?.kind === 'remove') continue
      const uid = uids.get(person.uid)!
      let target = shared.people.find((p) => p.uid === uid)
      if (!target) {
        target = { uid, name: person.name, role: 'person', max_age: person.max_age, has_pin: false, language: person.language, libraries: {} }
        shared.people.push(target)
        const pin = own.vault.pins[person.uid]
        if (pin) vault.pins[uid] = pin
      }
      target.libraries = { ...target.libraries, [here.key]: person.libraries[here.key] ?? [] }
      target.has_pin = !!vault.pins[uid]
      await pushPerson(shared, vault, here.key, target, accountOf(person.uid))
    }
  })
  await enter(home.uid)
}

/** Leaves the household on this install (the household and its servers stay). */
export function leaveHousehold() {
  household.set(null)
  unlocked.set(null)
}

/** Keeps this install's household in step with its master while the app is open. */
export function useFollowHousehold() {
  useEvents((event) => {
    if (event.type === 'household.changed') void sync().catch(() => {})
  })
  useEffect(() => {
    if (!household.get()) return
    void sync().catch(() => {})
    const timer = setInterval(() => void sync().catch(() => {}), 5 * 60_000)
    return () => clearInterval(timer)
  }, [])
}

/**
 * Adds a server to the household (unlocked): the person signed in there, as its owner or an admin,
 * becomes the unlocking person there. People get no libraries on it until they're chosen.
 */
export async function addServer(server: { key: string; url: string; name: string; api: ApiClient }): Promise<void> {
  const local = household.get()
  const open = unlocked.get()
  if (!local || !open) throw new Error('Unlock the household with an owner or admin password first.')
  const { token: manage } = await unwrap(server.api.POST('/api/v1/household/link', { body: { household_id: local.shared.id, person_uid: open.uid, name: deviceName() } }))
  const { token: install } = await unwrap(createClient(server.url, manage).POST('/api/v1/household/installs', { body: { name: 'Lithium' } }), false)
  await write((shared, vault) => {
    shared.servers = [...shared.servers.filter((s) => s.key !== server.key), { key: server.key, url: server.url, name: server.name, install }]
    vault.manage[server.key] = { ...(vault.manage[server.key] ?? {}), [open.uid]: manage }
  })
}
