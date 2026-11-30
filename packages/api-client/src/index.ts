// Typed client for the lithium-server API. `schema.d.ts` is generated: run `pnpm --filter @lithium/api-client generate`.
import createFetchClient from 'openapi-fetch'
import type { components, paths } from './schema'

export type { components, paths }
export type Schemas = components['schemas']

/**
 * A client for `/api/v1` on `baseUrl`. Same origin (empty `baseUrl`, the web UI): the session cookie.
 * Another origin (apps): no cookies, which the server never allows cross-origin; pass a bearer `token`.
 */
export function createApiClient(baseUrl = '', fetchImpl?: typeof fetch, token?: string) {
  return createFetchClient<paths>({
    baseUrl,
    credentials: baseUrl ? 'omit' : 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    fetch: fetchImpl,
  })
}

export type ApiClient = ReturnType<typeof createApiClient>
