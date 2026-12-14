import { describe, expect, it } from 'vitest'
import { checkFeedback, cleanText, DIAGNOSTICS_MAX, diagnosticsSummary, feedbackEmail, feedbackIssue, sendFeedback, type Feedback } from '../functions/lib/feedback'
import type { Env } from '../functions/lib/env'
import { buildMime } from '../functions/lib/mime'
import { feedbackHtml } from '../functions/lib/emailHtml'
import { verifyTurnstile } from '../functions/lib/turnstile'

const feature = { kind: 'feature', title: 'Lyrics', description: 'Show lyrics\nwhile a song plays.', email: '' }
const issue = { kind: 'issue', what: 'The TV app freezes', steps: '1. Open\n2. Play', platform: 'LG TV', version: '0.4.1', email: 'mia@example.org' }

describe('checkFeedback', () => {
  it('accepts a feature request and keeps line breaks', () => {
    const r = checkFeedback(feature)
    expect(r.ok && r.feedback).toEqual({ kind: 'feature', title: 'Lyrics', description: 'Show lyrics\nwhile a song plays.', email: '' })
  })

  it('accepts an issue', () => {
    expect(checkFeedback(issue).ok).toBe(true)
  })

  it.each([
    [{ ...feature, title: '' }, 'title'],
    [{ ...feature, title: 'x'.repeat(121) }, 'under 120'],
    [{ ...feature, description: '  ' }, 'Describe what you would like'],
    [{ ...feature, description: 'x'.repeat(4001) }, 'under 4000'],
    [{ ...feature, email: 'not-an-email' }, 'email'],
    [{ ...issue, what: '' }, 'what happened'],
    [{ ...issue, platform: 'Toaster' }, 'where it happened'],
    [{ ...issue, version: 'x'.repeat(41) }, 'version'],
    [{ ...issue, kind: 'spam' }, 'not valid'],
  ])('rejects %o', (input, error) => {
    const r = checkFeedback(input)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toContain(error)
  })

  it('rejects non-objects', () => {
    expect(checkFeedback(null).ok).toBe(false)
  })

  it('strips control and invisible characters but keeps paragraphs', () => {
    expect(cleanText('a\u0000b\r\nc‮\n\n\n\nd')).toBe('ab\nc\n\nd')
  })
})

describe('feedbackEmail', () => {
  it('names the kind in the subject and gives a reference', () => {
    const f = checkFeedback(issue)
    const mail = f.ok ? feedbackEmail(f.feedback, 'abc') : null
    expect(mail?.subject).toBe('[Issue] LG TV: The TV app freezes')
    expect(mail?.text).toContain('Steps to reproduce:\n1. Open')
    expect(mail?.text).toContain('From: mia@example.org')
    expect(mail?.text).toContain('Ref: abc')
    expect(mail?.text).not.toContain('Sent from the app')
  })

  it('marks messages from the app', () => {
    const f = checkFeedback(issue)
    const mail = f.ok ? feedbackEmail(f.feedback, 'abc', 'app') : null
    expect(mail?.subject).toBe('[App] [Issue] LG TV: The TV app freezes')
    expect(mail?.text).toContain('Sent from the app')
    expect(mail?.html).toContain('Sent from the app')
    expect(mail?.html).not.toContain('Sent from the form')
  })
})

describe('feedbackHtml', () => {
  const feature = { kind: 'feature' as const, title: '<script>alert(1)</script>', description: 'Line "one"\nLine two', email: '' }

  it('escapes what visitors type and keeps their line breaks', () => {
    const html = feedbackHtml(feature, 'abc')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('Line &quot;one&quot;<br>Line two')
    expect(html).toContain('Ref abc')
  })

  it('says whether the sender can be answered', () => {
    expect(feedbackHtml(feature, 'abc')).toContain('can’t be answered')
    expect(feedbackHtml({ ...feature, email: 'mia@example.org' }, 'abc')).toContain('to answer mia@example.org')
  })
})

describe('buildMime', () => {
  const mail = { from: 'website@lithium.stream', to: 'devops@lithium.stream', subject: '[Feature] Lyrics', text: 'Hello é', messageId: 'abc@lithium.stream', date: new Date(0) }

  it('builds headers and a base64 body', () => {
    const raw = buildMime(mail)
    expect(raw).toContain('Subject: [Feature] Lyrics\r\n')
    expect(raw).toContain('Content-Transfer-Encoding: base64')
    const body = raw.split('\r\n\r\n')[1]!
    expect(new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\r\n/g, '')), (c) => c.charCodeAt(0)))).toBe('Hello é')
  })

  it('never lets a line break into a header', () => {
    const raw = buildMime({ ...mail, subject: 'Hi\r\nBcc: victim@example.org', replyTo: 'a@b.co\nBcc: x@y.z' })
    expect(raw).not.toMatch(/\r\nBcc:/)
    expect(raw).toContain('Reply-To: a@b.co Bcc: x@y.z')
  })

  it('sends text and HTML as alternatives when there is HTML', () => {
    const raw = buildMime({ ...mail, html: '<p>Hello</p>' })
    const boundary = raw.match(/boundary="([^"]+)"/)![1]!
    expect(raw).toContain(`--${boundary}\r\nContent-Type: text/plain; charset=utf-8`)
    expect(raw).toContain(`--${boundary}\r\nContent-Type: text/html; charset=utf-8`)
    expect(raw.endsWith(`--${boundary}--`)).toBe(true)
    expect(buildMime(mail)).not.toContain('multipart')
  })

  it('encodes non-ASCII subjects', () => {
    expect(buildMime({ ...mail, subject: 'Idée' })).toContain('Subject: =?UTF-8?B?')
  })
})

describe('verifyTurnstile', () => {
  const reply = (body: unknown, ok = true) => (async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 })) as typeof fetch

  it('passes when Cloudflare says success', async () => {
    expect(await verifyTurnstile('tok', 'secret', '1.2.3.4', reply({ success: true }))).toBe(true)
  })

  it('fails when Cloudflare says no, errors or is unreachable', async () => {
    expect(await verifyTurnstile('tok', 'secret', null, reply({ success: false }))).toBe(false)
    expect(await verifyTurnstile('tok', 'secret', null, reply({}, false))).toBe(false)
    expect(await verifyTurnstile('tok', 'secret', null, (async () => { throw new Error('down') }) as typeof fetch)).toBe(false)
  })

  it('fails without a token or a secret', async () => {
    expect(await verifyTurnstile('', 'secret', null, reply({ success: true }))).toBe(false)
    expect(await verifyTurnstile('tok', '', null, reply({ success: true }))).toBe(false)
  })
})

describe('diagnostics', () => {
  const report = {
    app: { version: '0.2.0', platform: 'LG TV', route: '/title/abc' },
    servers: [{ name: 'Den', diagnostics: { version: '0.2.0' } }],
    playback: { current: { title: 'Heat' } },
    errors: { uncaught: [{ message: 'old' }, { message: 'TypeError: x is undefined' }], requests: [{ method: 'GET', path: '/api/v1/items/3', status: 500, requestId: 'req-1' }] },
  }

  it('are taken on the app endpoint only', () => {
    const app = checkFeedback({ ...issue, diagnostics: report }, { diagnostics: true })
    expect(app.ok && app.feedback.kind === 'issue' && JSON.parse(app.feedback.diagnostics!)).toEqual(report)
    const site = checkFeedback({ ...issue, diagnostics: report })
    expect(site.ok && site.feedback.kind === 'issue' && site.feedback.diagnostics).toBeUndefined()
  })

  it('refuses a report that is not an object, or too large', () => {
    expect(checkFeedback({ ...issue, diagnostics: [1] }, { diagnostics: true }).ok).toBe(false)
    const big = checkFeedback({ ...issue, diagnostics: { pad: 'x'.repeat(DIAGNOSTICS_MAX) } }, { diagnostics: true })
    expect(!big.ok && big.error).toContain('too large')
  })

  it('summarises the report and attaches it', () => {
    expect(diagnosticsSummary(JSON.stringify(report))).toEqual([
      ['App', '0.2.0 · LG TV'],
      ['Server', '0.2.0'],
      ['Page', '/title/abc'],
      ['Playing', 'Heat'],
      ['Last error', 'TypeError: x is undefined'],
      ['Last failed call', '500 GET /api/v1/items/3 req-1'],
    ])
    const checked = checkFeedback({ ...issue, diagnostics: report }, { diagnostics: true })
    const mail = checked.ok ? feedbackEmail(checked.feedback, 'abc', 'app') : null
    expect(mail?.text).toContain('Playing: Heat')
    expect(mail?.html).toContain('Diagnostics (attached)')
    expect(mail?.attachments?.[0]).toMatchObject({ filename: 'diagnostics-abc.json', contentType: 'application/json' })
  })

  it('ignores values of the wrong type in the summary', () => {
    expect(diagnosticsSummary(JSON.stringify({ app: { version: { evil: true } }, errors: 'nope' }))).toEqual([])
  })
})

describe('buildMime attachments', () => {
  it('sends the message then the file as multipart/mixed', () => {
    const raw = buildMime({ from: 'a@b.co', to: 'c@d.co', subject: 'S', text: 'Hi', html: '<p>Hi</p>', messageId: 'm@x', attachments: [{ filename: 'diag"\r\nX: y.json', contentType: 'application/json', content: '{"a":1}' }] })
    const mixed = raw.match(/multipart\/mixed; boundary="([^"]+)"/)![1]!
    expect(raw).toContain(`--${mixed}\r\nContent-Type: multipart/alternative`)
    expect(raw).toContain('Content-Disposition: attachment; filename="diag X: y.json"')
    expect(raw).not.toMatch(/\r\nX: y/)
    expect(raw.endsWith(`--${mixed}--`)).toBe(true)
    const file = raw.split('Content-Transfer-Encoding: base64\r\n\r\n').at(-1)!.split('\r\n--')[0]!
    expect(atob(file.replace(/\r\n/g, ''))).toBe('{"a":1}')
  })
})

describe('GitHub issues', () => {
  const checked = (input: object) => {
    const r = checkFeedback(input, { diagnostics: true })
    if (!r.ok) throw new Error(r.error)
    return r.feedback
  }

  it('posts only when the sender asked, with github: true exactly', () => {
    expect(checked({ ...feature, github: true }).github).toBe(true)
    expect(checked({ ...feature, github: 'yes' }).github).toBeUndefined()
    expect(checked(feature).github).toBeUndefined()
  })

  it('builds a feature request from what the sender wrote', () => {
    const i = feedbackIssue(checked(feature), 'website')
    expect(i.title).toBe('Lyrics')
    expect(i.body).toContain('Show lyrics\nwhile a song plays.')
    expect(i.body).toContain('Sent through the form on lithium.stream')
    expect(i.labels).toEqual(['feature request', 'from website'])
  })

  it('builds a bug report without the email or the diagnostics', () => {
    const f = checked({ ...issue, diagnostics: { app: { version: '0.4.1', platform: 'tizen', route: '/secret-route' }, servers: [{ address: 'http://10.0.0.9:8730', diagnostics: { version: '0.6.5' } }] } })
    const i = feedbackIssue(f, 'app')
    expect(i.body).toContain('**Versions:** app 0.4.1 · tizen, server 0.6.5')
    expect(i.title).toBe('The TV app freezes')
    expect(i.body).toContain('### Steps to reproduce\n\n1. Open')
    expect(i.body).toContain('**Where:** LG TV · version 0.4.1')
    expect(i.labels).toEqual(['bug', 'from app'])
    const all = JSON.stringify(i)
    expect(all).not.toContain('mia@example.org')
    expect(all).not.toContain('secret-route')
    expect(all).not.toContain('10.0.0.9')
  })

  it('cuts a long first line to the title limit', () => {
    const i = feedbackIssue(checked({ ...issue, what: 'x'.repeat(300) + '\nmore' }), 'app')
    expect([...i.title]).toHaveLength(120)
  })

  it('defuses mentions but keeps issue references', () => {
    const i = feedbackIssue(checked({ ...feature, description: 'like @octocat said, see #12; mail a@b' }), 'website')
    expect(i.body).toContain('@\u200Boctocat')
    expect(i.body).not.toMatch(/@octocat/)
    expect(i.body).toContain('#12')
  })
})

describe('sendFeedback with GitHub', () => {
  const f = { kind: 'feature', title: 'Lyrics', description: 'Please', email: 'mia@example.org', github: true } as Feedback
  function setup({ mail = 204, gh = 201 as number | 'throw', token = 'tok' as string | undefined } = {}) {
    const mails: { text: string; html: string }[] = []
    const calls: { url: string; init: RequestInit }[] = []
    const env = { GITHUB_ISSUES_TOKEN: token, MAILER: { fetch: async (_: string, init: RequestInit) => (mails.push(JSON.parse(init.body as string)), new Response(null, { status: mail })) } } as unknown as Env
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      if (gh === 'throw') throw new Error('timeout')
      return new Response(JSON.stringify({ number: 42, html_url: 'https://github.com/Element-3-Labs/lithium/issues/42' }), { status: gh })
    }) as unknown as typeof fetch
    return { env, fetchImpl, mails, calls }
  }
  const body = async (res: Response) => (await res.json()) as { ok?: true; issue?: { number: number; url: string }; error?: string }

  it('opens the issue, then emails the team with its link', async () => {
    const { env, fetchImpl, mails, calls } = setup()
    const res = await sendFeedback(env, f, 'website', {}, fetchImpl)
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ ok: true, issue: { number: 42, url: 'https://github.com/Element-3-Labs/lithium/issues/42' } })
    expect(calls[0]!.url).toBe('https://api.github.com/repos/Element-3-Labs/lithium/issues')
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer tok')
    expect(calls[0]!.init.body).not.toContain('mia@example.org')
    expect(mails[0]!.text).toContain('GitHub: #42 https://github.com/Element-3-Labs/lithium/issues/42')
    expect(mails[0]!.html).toContain('#42</a>')
  })

  it('keeps a private message off GitHub', async () => {
    const { env, fetchImpl, mails, calls } = setup()
    const res = await sendFeedback(env, { ...f, github: undefined }, 'website', {}, fetchImpl)
    expect(await body(res)).toEqual({ ok: true })
    expect(calls).toHaveLength(0)
    expect(mails[0]!.text).toContain('GitHub: kept private by the sender')
  })

  it.each([['no token', { token: '' }], ['GitHub 503', { gh: 503 }], ['GitHub timeout', { gh: 'throw' as const }]])('emails alone on %s', async (_, opts) => {
    const { env, fetchImpl, mails } = setup(opts)
    const res = await sendFeedback(env, f, 'app', {}, fetchImpl)
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ ok: true })
    expect(mails[0]!.text).toContain('GitHub: the issue could not be opened')
  })

  it('succeeds with the issue when only the mailer fails', async () => {
    const { env, fetchImpl } = setup({ mail: 500 })
    const res = await sendFeedback(env, f, 'app', {}, fetchImpl)
    expect(res.status).toBe(200)
    expect((await body(res)).issue?.number).toBe(42)
  })

  it('fails when neither went out', async () => {
    const { env, fetchImpl } = setup({ mail: 500, gh: 503 })
    expect((await sendFeedback(env, f, 'app', {}, fetchImpl)).status).toBe(502)
  })

  describe('a diagnostic report', () => {
    const r = checkFeedback({ ...issue, github: true, diagnostics: { app: { version: '0.6.5', route: '/secret-route' } } }, { diagnostics: true })
    if (!r.ok) throw new Error(r.error)
    const report = r.feedback
    const kept = () => {
      const puts: { key: string; value: string; ttl?: number }[] = []
      const REPORTS = { put: async (key: string, value: string, o?: { expirationTtl?: number }) => void puts.push({ key, value, ttl: o?.expirationTtl }) } as unknown as Env['REPORTS']
      return { puts, REPORTS }
    }

    it('is kept privately for 90 days, the issue giving its reference only', async () => {
      const { env, fetchImpl, calls, mails } = setup()
      const { puts, REPORTS } = kept()
      await sendFeedback({ ...env, REPORTS }, report, 'app', {}, fetchImpl)
      expect(puts).toHaveLength(1)
      expect(puts[0]!.value).toContain('/secret-route')
      expect(puts[0]!.ttl).toBe(90 * 24 * 60 * 60)
      const posted = calls[0]!.init.body as string
      expect(posted).toContain(`kept privately for the team, ref \`${puts[0]!.key}\``)
      expect(posted).not.toContain('secret-route')
      expect(mails[0]!.text).toContain(`Ref: ${puts[0]!.key}`)
    })

    it('is not kept for a private message', async () => {
      const { env, fetchImpl } = setup()
      const { puts, REPORTS } = kept()
      await sendFeedback({ ...env, REPORTS }, { ...report, github: undefined }, 'app', {}, fetchImpl)
      expect(puts).toHaveLength(0)
    })

    it('leaves the reference out when it could not be kept', async () => {
      const { env, fetchImpl, calls } = setup()
      const REPORTS = { put: async () => Promise.reject(new Error('down')) } as unknown as Env['REPORTS']
      const res = await sendFeedback({ ...env, REPORTS }, report, 'app', {}, fetchImpl)
      expect(res.status).toBe(200)
      expect(calls[0]!.init.body as string).not.toContain('Diagnostic report')
    })
  })
})
