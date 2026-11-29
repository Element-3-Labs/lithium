// Typed client for the lithium-server API. `schema.d.ts` is generated: run `pnpm --filter @lithium/api-client generate`.
import createFetchClient from 'openapi-fetch'
import type { components, paths } from './schema'

export type { components, paths }
export type Schemas = components['schemas']

/** A client for `/api/v1` on `baseUrl` (same origin when empty), sending the session cookie. */
export function createApiClient(baseUrl = '', fetchImpl?: typeof fetch) {
  return createFetchClient<paths>({ baseUrl, credentials: 'include', fetch: fetchImpl })
}

export type ApiClient = ReturnType<typeof createApiClient>
