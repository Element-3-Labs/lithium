import { clean } from './donation'
import { feedbackHtml } from './emailHtml'

export const PLATFORMS = ['Web browser', 'macOS', 'Windows', 'Linux', 'Android TV / Google TV', 'Fire TV', 'Apple TV', 'Samsung TV', 'LG TV', 'Xbox', 'Server'] as const
export const TITLE_MAX = 120
export const TEXT_MAX = 4000
export const VERSION_MAX = 40

export type Feedback =
  | { kind: 'feature'; title: string; description: string; email: string }
  | { kind: 'issue'; what: string; steps: string; platform: string; version: string; email: string }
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
export function feedbackEmail(f: Feedback, id: string): { subject: string; text: string; html: string } {
  const from = f.email ? `From: ${f.email}` : 'From: anonymous (no email given)'
  const html = feedbackHtml(f, id)
  if (f.kind === 'feature') {
    return { subject: `[Feature] ${f.title}`, text: `${f.title}\n\n${f.description}\n\n--\n${from}\nRef: ${id}\n`, html }
  }
  const lines = [`What happened:\n${f.what}`]
  if (f.steps) lines.push(`Steps to reproduce:\n${f.steps}`)
  lines.push(`Where: ${f.platform}${f.version ? ` · version ${f.version}` : ''}`)
  return { subject: `[Issue] ${f.platform}: ${f.what.split('\n')[0]!.slice(0, 80)}`, text: `${lines.join('\n\n')}\n\n--\n${from}\nRef: ${id}\n`, html }
}
