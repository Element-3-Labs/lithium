import { type ApiClient, createApiClient } from '@lithium/api-client'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

/** Server messages are lowercase fragments; shown alone they read as sentences. */
function sentence(text: string): string {
  const t = text.trim()
  return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.')
}

/** Unwraps an openapi-fetch result: data, or an `ApiError` with the server's message. */
export async function unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  let result: Awaited<typeof call>
  try {
    result = await call
  } catch {
    throw new ApiError(0, 'The server can’t be reached.')
  }
  if (result.response.ok) return result.data as T
  const detail = (result.error as { detail?: unknown } | undefined)?.detail
  throw new ApiError(result.response.status, typeof detail === 'string' && detail ? sentence(detail) : `Something went wrong (${result.response.status}).`)
}

export function client(server: string, token?: string | null): ApiClient {
  return createApiClient(server, (input, init) => fetch(input, init), token ?? undefined)
}
