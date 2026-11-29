import { createApiClient, type ApiClient } from '@lithium/api-client'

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

let client: ApiClient | undefined

/** The shared API client. */
export function useApi(): ApiClient {
  client ??= createApiClient('', (input, init) => fetch(input, init))
  return client
}

/**
 * Unwraps an openapi-fetch result: returns data, throws ApiError otherwise.
 * A 401 sends the user to sign in (session expired or revoked).
 */
export async function unwrap<T>(request: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result: { data?: T; error?: unknown; response: Response }
  try {
    result = await request
  } catch {
    throw new ApiError(0, problemMessage(0, null))
  }
  const { data, error, response } = result
  if (response.ok) return data as T
  if (response.status === 401 && !location.pathname.startsWith('/login') && !location.pathname.startsWith('/setup')) {
    await navigateTo({ path: '/login', query: { next: location.pathname + location.search } })
  }
  throw new ApiError(response.status, problemMessage(response.status, error))
}
