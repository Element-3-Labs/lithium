/** Checks a Cloudflare Turnstile token on the server. Any failure, network included, counts as not verified. */
export async function verifyTurnstile(token: unknown, secret: string, ip: string | null, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (typeof token !== 'string' || !token || !secret) return false
  const form = new URLSearchParams({ secret, response: token })
  if (ip) form.set('remoteip', ip)
  try {
    const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
    if (!res.ok) return false
    const data = (await res.json()) as { success?: boolean }
    return data.success === true
  } catch {
    return false
  }
}
