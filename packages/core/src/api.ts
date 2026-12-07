import { type ApiClient, createApiClient } from '@lithium/api-client'

/** An API failure with the server's problem-details message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/** The message to show for a failed response body (RFC 9457 problem details or plain text). */
export function problemMessage(status: number, body: unknown): string {
  // Server messages are lowercase fragments; shown alone they read as sentences.
  const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?]$/.test(text) ? '' : '.')
  if (body && typeof body === 'object') {
    const problem = body as { detail?: unknown; title?: unknown }
    if (typeof problem.detail === 'string' && problem.detail) return sentence(problem.detail)
    if (typeof problem.title === 'string' && problem.title) return sentence(problem.title)
  }
  if (typeof body === 'string' && body.trim()) return sentence(body.trim())
  return status === 0 ? 'The server could not be reached.' : `Something went wrong (${status}).`
}

let onUnauthorized: ((url: string) => void | Promise<void>) | undefined

/** What to do when a server refuses the session (401): usually ask to sign in to it again. Gets the refused request's URL. */
export function setUnauthorizedHandler(handler: ((url: string) => void | Promise<void>) | undefined) {
  onUnauthorized = handler
}

/**
 * Unwraps an openapi-fetch result: returns data, throws `ApiError` otherwise. A 401 calls the
 * unauthorized handler, unless `session` is false: the request used another token (a household's),
 * whose refusal says nothing about the person's sign-in.
 */
export async function unwrap<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>, session = true): Promise<T> {
  let result: { data?: T; error?: unknown; response: Response }
  try {
    result = await request
  } catch {
    throw new ApiError(0, problemMessage(0, null))
  }
  const { data, error, response } = result
  if (response.ok) return data as T
  if (response.status === 401 && session) await onUnauthorized?.(response.url)
  throw new ApiError(response.status, problemMessage(response.status, error))
}

/**
 * A client for `server` (`''` = this page's own server, authenticated by its session cookie),
 * or another origin with a bearer `token` (apps: cookies never cross origins).
 */
export function createClient(server: string, token?: string | null, fetchImpl: typeof fetch = (input, init) => fetch(input, init)): ApiClient {
  return createApiClient(server, fetchImpl, token ?? undefined)
}

export type { ApiClient }
