import { describe, expect, it } from 'vitest'
import { checkFeedback, cleanText, feedbackEmail } from '../functions/lib/feedback'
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
