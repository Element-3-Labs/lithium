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

export type Attachment = { filename: string; contentType: string; content: string }
export type Mail = { from: string; to: string; subject: string; text: string; html?: string; attachments?: Attachment[]; replyTo?: string; messageId: string; date?: Date }

const body = (s: string) => b64(s).match(/.{1,76}/g) ?? ['']

/** Attachment filenames: header-safe, quotes and backslashes out, ASCII only. */
const filename = (s: string) => header(s).replace(/["\\]/g, '').replace(/[^\x20-\x7e]/g, '_') || 'attachment'

export function buildMime(m: Mail): string {
  const boundary = `lithium-${crypto.randomUUID()}`
  const message = m.html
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
  // With attachments: multipart/mixed, the message first, then each file.
  const mixed = `lithium-mixed-${crypto.randomUUID()}`
  const content = m.attachments?.length
    ? [
        `Content-Type: multipart/mixed; boundary="${mixed}"`,
        '',
        `--${mixed}`,
        ...message,
        ...m.attachments.flatMap((a) => [
          `--${mixed}`,
          `Content-Type: ${header(a.contentType)}; name="${filename(a.filename)}"`,
          `Content-Disposition: attachment; filename="${filename(a.filename)}"`,
          'Content-Transfer-Encoding: base64',
          '',
          ...body(a.content),
        ]),
        `--${mixed}--`,
      ]
    : message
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
