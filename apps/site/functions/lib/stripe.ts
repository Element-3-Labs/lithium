const TOLERANCE_SECONDS = 300

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

const sameText = (a: string, b: string) => {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** Checks a `Stripe-Signature` header (t=…,v1=…) against the raw body, as Stripe documents it. */
export async function verifyStripeSignature(payload: string, header: string | null, secret: string, now = Date.now() / 1000): Promise<boolean> {
  if (!header || !secret) return false
  const parts = header.split(',').map((p) => p.split('=') as [string, string | undefined])
  const timestamp = Number(parts.find(([k]) => k === 't')?.[1])
  const signatures = parts.filter(([k, v]) => k === 'v1' && v).map(([, v]) => v!)
  if (!Number.isFinite(timestamp) || !signatures.length || Math.abs(now - timestamp) > TOLERANCE_SECONDS) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const expected = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${payload}`)))
  return signatures.some((s) => sameText(s, expected))
}

/** Builds the header Stripe would send; used by tests and local checks. */
export async function signStripePayload(payload: string, secret: string, timestamp: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return `t=${timestamp},v1=${hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${payload}`)))}`
}
