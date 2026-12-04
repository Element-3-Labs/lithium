// An email (plain text, optionally with an HTML version) as raw MIME, for Cloudflare's send_email binding.

/** Header values never carry line breaks: no header injection from what visitors type. */
const header = (v: string) => v.replace(/[\r\n]+/g, ' ').trim()

const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

/** RFC 2047 for non-ASCII subjects. */
const encodeWord = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`)

export type Mail = { from: string; to: string; subject: string; text: string; html?: string; replyTo?: string; messageId: string; date?: Date }

const body = (s: string) => b64(s).match(/.{1,76}/g) ?? ['']

export function buildMime(m: Mail): string {
  const boundary = `lithium-${crypto.randomUUID()}`
  const content = m.html
    ? [
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        ...body(m.text),
        `--${boundary}`,
        'Content-Type: text/html; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        ...body(m.html),
        `--${boundary}--`,
      ]
    : ['Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', ...body(m.text)]
  const lines = [
    `From: Lithium website <${header(m.from)}>`,
    `To: ${header(m.to)}`,
    ...(m.replyTo ? [`Reply-To: ${header(m.replyTo)}`] : []),
    `Subject: ${encodeWord(header(m.subject))}`,
    `Date: ${(m.date ?? new Date()).toUTCString()}`,
    `Message-ID: <${header(m.messageId)}>`,
    'MIME-Version: 1.0',
    ...content,
  ]
  return lines.join('\r\n')
}
