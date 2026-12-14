import { clean } from './text'
import { type Env, json } from './env'
import type { Attachment } from './mime'
import { feedbackHtml } from './emailHtml'

// The file itself, not the package index, which pulls in the API client.
import { DIAGNOSTICS_MAX, PLATFORMS, TEXT_MAX, TITLE_MAX, VERSION_MAX } from '@lithium/core/src/feedback'

export { DIAGNOSTICS_MAX, PLATFORMS, TEXT_MAX, TITLE_MAX, VERSION_MAX }

/** `github`: the sender ticked "Post it on GitHub" (absent from older apps, which then only email). */
export type Feedback =
  | { kind: 'feature'; title: string; description: string; email: string; github?: true }
  | { kind: 'issue'; what: string; steps: string; platform: string; version: string; email: string; diagnostics?: string; github?: true }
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

/** `diagnostics`: whether this endpoint takes the app's diagnostic report (the website's doesn't). */
export function checkFeedback(input: unknown, { diagnostics: takesDiagnostics = false } = {}): Checked {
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
    return { ok: true, feedback: { kind: 'feature', title, description, email, ...(body.github === true && { github: true as const }) } }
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
    const feedback: Feedback = { kind: 'issue', what, steps, platform, version, email, ...(body.github === true && { github: true as const }) }
    const report = body.diagnostics
    if (takesDiagnostics && report !== undefined && report !== null) {
      if (typeof report !== 'object' || Array.isArray(report)) return { ok: false, error: 'The diagnostic report is not valid.' }
      const json = JSON.stringify(report, null, 2)
      if (new TextEncoder().encode(json).length > DIAGNOSTICS_MAX) return { ok: false, error: 'The diagnostic report is too large. Switch it off and send again.' }
      feedback.diagnostics = json
    }
    return { ok: true, feedback }
  }

  return { ok: false, error: 'The request is not valid.' }
}

/** A string at `path` in the (untrusted) report, cut short; '' when absent. */
const pick = (value: unknown, ...path: (string | number)[]): string => {
  let v = value
  for (const key of path) v = typeof v === 'object' && v !== null ? (v as Record<string, unknown>)[key] : undefined
  return typeof v === 'string' || typeof v === 'number' ? [...String(v)].slice(0, 200).join('') : ''
}
const last = (value: unknown, ...path: string[]): unknown => {
  let v = value
  for (const key of path) v = typeof v === 'object' && v !== null ? (v as Record<string, unknown>)[key] : undefined
  return Array.isArray(v) ? v[v.length - 1] : undefined
}

/** The few lines of the diagnostic report worth reading before opening it. */
export function diagnosticsSummary(json: string): [string, string][] {
  const r: unknown = JSON.parse(json)
  const request = last(r, 'errors', 'requests')
  const rows: [string, string][] = [
    ['App', [pick(r, 'app', 'version'), pick(r, 'app', 'platform')].filter(Boolean).join(' · ')],
    ['Server', pick(r, 'servers', 0, 'diagnostics', 'version')],
    ['Page', pick(r, 'app', 'route')],
    ['Playing', pick(r, 'playback', 'current', 'title')],
    ['Last error', pick(last(r, 'errors', 'uncaught'), 'message')],
    ['Last failed call', request ? `${pick(request, 'status')} ${pick(request, 'method')} ${pick(request, 'path')} ${pick(request, 'requestId')}`.trim() : ''],
  ]
  return rows.filter(([, v]) => v)
}

export const REPO = 'Element-3-Labs/lithium'
export type Issue = { number: number; url: string }
/** What became of the GitHub issue: opened, not asked for, or not opened (no token, GitHub failed). */
export type Posted = Issue | 'private' | 'failed'

/** Stops GitHub linking (and notifying) an account named in the sender's text. */
const defuse = (s: string) => s.replace(/@(?=[A-Za-z0-9])/g, '@​')

/** The versions in a diagnostic report: the only part of it safe to make public (not the page, what played, errors or addresses). */
export function diagnosticsVersions(json: string): string {
  const r: unknown = JSON.parse(json)
  const app = [pick(r, 'app', 'version'), pick(r, 'app', 'platform')].filter(Boolean).join(' · ')
  const server = pick(r, 'servers', 0, 'diagnostics', 'version')
  return [app && `app ${app}`, server && `server ${server}`].filter(Boolean).join(', ')
}

/** The public GitHub issue: only what the sender wrote, plus platform and version (and the report's versions). Never the email or the rest of the diagnostics. */
export function feedbackIssue(f: Feedback, source: Source, report?: string): { title: string; body: string; labels: string[] } {
  const footer = `\n\n---\n_Sent through ${source === 'app' ? 'the Lithium app' : 'the form on lithium.stream'}._`
  const labels = [f.kind === 'feature' ? 'feature request' : 'bug', source === 'app' ? 'from app' : 'from website']
  if (f.kind === 'feature') return { title: defuse(f.title), body: defuse(f.description) + footer, labels }
  const parts = [`### What happened\n\n${f.what}`]
  if (f.steps) parts.push(`### Steps to reproduce\n\n${f.steps}`)
  parts.push(`**Where:** ${f.platform}${f.version ? ` · version ${f.version}` : ''}`)
  const versions = f.diagnostics ? diagnosticsVersions(f.diagnostics) : ''
  if (versions) parts.push(`**Versions:** ${versions}`)
  // Kept privately (`keepReport`): the team's agent reads it by this reference.
  if (report) parts.push(`**Diagnostic report:** kept privately for the team, ref \`${report}\``)
  return { title: defuse([...f.what.split('\n')[0]!].slice(0, TITLE_MAX).join('')), body: defuse(parts.join('\n\n')) + footer, labels }
}

const postedLine = (posted: Posted) =>
  posted === 'private' ? 'GitHub: kept private by the sender' : posted === 'failed' ? 'GitHub: the issue could not be opened' : `GitHub: #${posted.number} ${posted.url}`

/** The email the team receives. */
export function feedbackEmail(f: Feedback, id: string, source: Source = 'website', posted?: Posted): { subject: string; text: string; html: string; attachments?: Attachment[] } {
  const from = `${f.email ? `From: ${f.email}` : 'From: anonymous (no email given)'}${source === 'app' ? '\nSent from the app' : ''}${posted ? `\n${postedLine(posted)}` : ''}`
  const tag = source === 'app' ? '[App] ' : ''
  if (f.kind === 'feature') {
    return { subject: `${tag}[Feature] ${f.title}`, text: `${f.title}\n\n${f.description}\n\n--\n${from}\nRef: ${id}\n`, html: feedbackHtml(f, id, source, [], posted) }
  }
  const summary = f.diagnostics ? diagnosticsSummary(f.diagnostics) : []
  const lines = [`What happened:\n${f.what}`]
  if (f.steps) lines.push(`Steps to reproduce:\n${f.steps}`)
  lines.push(`Where: ${f.platform}${f.version ? ` · version ${f.version}` : ''}`)
  if (f.diagnostics) lines.push(`Diagnostics (attached as diagnostics-${id}.json):\n${summary.map(([k, v]) => `${k}: ${v}`).join('\n')}`)
  return {
    subject: `${tag}[Issue] ${f.platform}: ${f.what.split('\n')[0]!.slice(0, 80)}`,
    text: `${lines.join('\n\n')}\n\n--\n${from}\nRef: ${id}\n`,
    html: feedbackHtml(f, id, source, summary, posted),
    attachments: f.diagnostics ? [{ filename: `diagnostics-${id}.json`, contentType: 'application/json', content: f.diagnostics }] : undefined,
  }
}

/** Opens the public issue; null when GitHub refuses or takes more than 10 s. */
export async function openIssue(token: string, f: Feedback, source: Source, fetchImpl: typeof fetch = fetch, report?: string): Promise<Issue | null> {
  try {
    const res = await fetchImpl(`https://api.github.com/repos/${REPO}/issues`, {
      method: 'POST',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'user-agent': 'lithium.stream',
        'x-github-api-version': '2022-11-28',
      },
      body: JSON.stringify(feedbackIssue(f, source, report)),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      console.error('github refused the issue', res.status, await res.text())
      return null
    }
    const issue = (await res.json()) as { number?: unknown; html_url?: unknown }
    return typeof issue.number === 'number' && typeof issue.html_url === 'string' ? { number: issue.number, url: issue.html_url } : null
  } catch (e) {
    console.error('github unreachable', e)
    return null
  }
}

/** How long a kept diagnostic report stays readable. */
export const REPORT_DAYS = 90

/** Keeps a posted issue's diagnostic report privately under `id`; false when there is nowhere to keep it or that failed. */
export async function keepReport(env: Env, id: string, report: string): Promise<boolean> {
  if (!env.REPORTS) return false
  try {
    await env.REPORTS.put(id, report, { expirationTtl: REPORT_DAYS * 24 * 60 * 60 })
    return true
  } catch (e) {
    console.error('report not kept', e)
    return false
  }
}

/**
 * Opens the GitHub issue when the sender asked for it (its diagnostic report kept privately, by
 * reference), then emails the team (with the issue's link). Succeeds when either went out: a message
 * is lost only when both fail. Only a posted issue's report is stored.
 */
export async function sendFeedback(env: Env, f: Feedback, source: Source, headers: Record<string, string> = {}, fetchImpl: typeof fetch = fetch): Promise<Response> {
  const id = crypto.randomUUID()
  const posting = !!f.github && !!env.GITHUB_ISSUES_TOKEN
  const report = posting && f.kind === 'issue' && f.diagnostics && (await keepReport(env, id, f.diagnostics)) ? id : undefined
  const issue = posting ? await openIssue(env.GITHUB_ISSUES_TOKEN!, f, source, fetchImpl, report) : null
  const posted: Posted = !f.github ? 'private' : (issue ?? 'failed')
  let mailed = false
  if (env.MAILER) {
    try {
      const res = await env.MAILER.fetch('https://mailer/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, ...feedbackEmail(f, id, source, posted), replyTo: f.email || undefined }),
      })
      mailed = res.ok
      if (!res.ok) console.error('mailer refused', res.status, await res.text())
    } catch (e) {
      console.error('mailer unreachable', e)
    }
  }
  if (!mailed && !issue) return json({ error: 'Your message couldn’t be sent right now. Please try again in a few minutes.' }, 502, headers)
  return json(issue ? { ok: true, issue } : { ok: true }, 200, headers)
}
