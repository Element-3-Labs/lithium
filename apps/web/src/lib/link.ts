import { type ApiError, createClient, unwrap } from '@lithium/core'
import { deviceName } from './connection'
import { refreshLibraries } from './libraries'
import { api, putServer, type ServerEntry, servers } from './servers'
import { reachable } from './nearby'
import { loadSession } from './session'

/** A server handed to another device, with that device's own token there. */
export type LinkedServer = { url: string; name: string; key: string; token: string }

/** Where another device reaches a server: its address, or this page's own for the page's server. */
export const addressOf = (server: ServerEntry) => server.url || location.origin

/** A new sign-in on each server for another device (named `name` until it renames itself). */
export function mintBundle(chosen: ServerEntry[], name = 'Linked device'): Promise<LinkedServer[]> {
  return Promise.all(
    chosen.map(async (server) => {
      try {
        const { token } = await unwrap(api(server.key).POST('/api/v1/me/devices', { body: { name } }))
        return { url: await reachable(addressOf(server)), name: server.name, key: server.key, token }
      } catch (e) {
        // Servers from before device linking don't know this request.
        if ((e as ApiError).status === 404 || (e as ApiError).status === 405) {
          throw new Error(`${server.name || 'A server'} needs an update before it can link devices.`)
        }
        throw e
      }
    }),
  )
}

/** Signs out sign-ins minted for a device that never got them (its request expired). */
export async function revokeBundle(bundle: LinkedServer[]) {
  await Promise.all(bundle.map((server) => createClient(server.url, server.token).POST('/api/v1/auth/logout').catch(() => {})))
}

/** Adds servers handed over by another device, signed in, and names this device on each. */
export async function addServers(bundle: LinkedServer[]) {
  for (const server of bundle) {
    // The page's own server stays at this origin; its token works here as it does elsewhere.
    const own = servers.get().some((s) => s.key === server.key && s.url === '')
    putServer({ key: server.key, url: own ? '' : server.url, name: server.name, token: server.token, user: null })
    await api(server.key).PATCH('/api/v1/me/device', { body: { name: deviceName() } }).catch(() => {})
  }
  await loadSession(true)
  await refreshLibraries()
}
