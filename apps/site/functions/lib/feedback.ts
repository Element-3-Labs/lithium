import { clean } from './donation'
import { type Env, json } from './env'
import { feedbackHtml } from './emailHtml'

// The file itself, not the package index, which pulls in the API client.
import { PLATFORMS, TEXT_MAX, TITLE_MAX, VERSION_MAX } from '@lithium/core/src/feedback'

export { PLATFORMS, TEXT_MAX, TITLE_MAX, VERSION_MAX }

export type Feedback =
  | { kind: 'feature'; title: string; description: string; email: string }
  | { kind: 'issue'; what: string; steps: string; platform: string; version: string; email: string }
/** Which form it came from: the website's (robot-checked) or the app's (rate-limited). */
export type Source = 'website' | 'app'
export type Checked = { ok: true; feedback: Feedback } | { ok: false; error: string }

/** Multi-line text: keeps line breaks and tabs, drops other control and invisible characters. */
export const cleanText = (value: unknown): string =>
  typeof value === 'string'
    ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F\p{Cf}]/gu, '').replace(/\n{3,}/g, '\n\n').trim()
    : ''

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const len = (s: string) => [...s].length

export function checkFeedback(input: unknown): Checked {
  if (typeof input !== 'object' || input === null) return { ok: false, error: 'The request is not valid.' }
  const body = input as Record<string, unknown>
  const email = clean(body.email)
  if (email && (len(email) > 254 || !EMAIL.test(email))) return { ok: false, error: 'Check your email address, or leave it empty.' }

  if (body.kind === 'feature') {
    const title = clean(body.title)
    const description = cleanText(body.description)
    if (!title) return { ok: false, error: 'Give your idea a short title.' }
    if (len(title) > TITLE_MAX) return { ok: false, error: `Keep the title under ${TITLE_MAX} characters.` }
    if (!description) return { ok: false, error: 'Describe what you would like Lithium to do.' }
    if (len(description) > TEXT_MAX) return { ok: false, error: `Keep the description under ${TEXT_MAX} characters.` }
    return { ok: true, feedback: { kind: 'feature', title, description, email } }
  }

  if (body.kind === 'issue') {
    const what = cleanText(body.what)
    const steps = cleanText(body.steps)
    const platform = clean(body.platform)
    const version = clean(body.version)
    if (!what) return { ok: false, error: 'Describe what happened.' }
    if (len(what) > TEXT_MAX || len(steps) > TEXT_MAX) return { ok: false, error: `Keep each answer under ${TEXT_MAX} characters.` }
    if (!(PLATFORMS as readonly string[]).includes(platform)) return { ok: false, error: 'Choose where it happened.' }
    if (len(version) > VERSION_MAX) return { ok: false, error: `Keep the version under ${VERSION_MAX} characters.` }
    return { ok: true, feedback: { kind: 'issue', what, steps, platform, version, email } }
  }

  return { ok: false, error: 'The request is not valid.' }
}

/** The email the team receives. */
export function feedbackEmail(f: Feedback, id: string, source: Source = 'website'): { subject: string; text: string; html: string } {
  const from = `${f.email ? `From: ${f.email}` : 'From: anonymous (no email given)'}${source === 'app' ? '\nSent from the app' : ''}`
  const html = feedbackHtml(f, id, source)
  const tag = source === 'app' ? '[App] ' : ''
  if (f.kind === 'feature') {
    return { subject: `${tag}[Feature] ${f.title}`, text: `${f.title}\n\n${f.description}\n\n--\n${from}\nRef: ${id}\n`, html }
  }
  const lines = [`What happened:\n${f.what}`]
  if (f.steps) lines.push(`Steps to reproduce:\n${f.steps}`)
  lines.push(`Where: ${f.platform}${f.version ? ` · version ${f.version}` : ''}`)
  return { subject: `${tag}[Issue] ${f.platform}: ${f.what.split('\n')[0]!.slice(0, 80)}`, text: `${lines.join('\n\n')}\n\n--\n${from}\nRef: ${id}\n`, html }
}

/** Emails a checked message to the team through the mailer Worker. Nothing is stored. */
export async function sendFeedback(env: Env, f: Feedback, source: Source, headers: Record<string, string> = {}): Promise<Response> {
  const id = crypto.randomUUID()
  const unsent = json({ error: 'Your message couldn’t be sent right now. Please try again in a few minutes.' }, 502, headers)
  if (!env.MAILER) return unsent
  try {
    const res = await env.MAILER.fetch('https://mailer/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, ...feedbackEmail(f, id, source), replyTo: f.email || undefined }),
    })
    if (!res.ok) {
      console.error('mailer refused', res.status, await res.text())
      return unsent
    }
  } catch (e) {
    console.error('mailer unreachable', e)
    return unsent
  }
  return json({ ok: true }, 200, headers)
}
