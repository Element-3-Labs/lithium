// The HTML version of the feedback email: logo, content, footer. Inline styles and tables only,
// since mail clients strip <style> and most layout CSS.
import type { Feedback, Posted, Source } from './feedback'

export const LOGO_URL = 'https://lithium.stream/email/logo.png'

const C = { ground: '#141518', card: '#1c1d21', border: '#2a2b30', text: '#ececec', muted: '#9a9ba1', amber: '#e5a00d' }
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Visitor text: escaped, line breaks kept. */
const para = (s: string) => escapeHtml(s).replace(/\n/g, '<br>')

const section = (label: string, body: string) =>
  `<tr><td style="padding:20px 0 0">
<div style="font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:${C.muted};padding-bottom:6px">${escapeHtml(label)}</div>
<div style="font-size:15px;line-height:1.6;color:${C.text}">${para(body)}</div>
</td></tr>`

export function feedbackHtml(f: Feedback, id: string, source: Source = 'website', diagnostics: [string, string][] = [], posted?: Posted): string {
  const kind = f.kind === 'feature' ? 'Feature request' : 'Issue'
  const title = f.kind === 'feature' ? f.title : f.what.split('\n')[0]!
  const sections =
    f.kind === 'feature'
      ? section('Description', f.description)
      : [
          section('What happened', f.what),
          f.steps ? section('Steps to reproduce', f.steps) : '',
          section('Where', `${f.platform}${f.version ? ` · version ${f.version}` : ''}`),
          diagnostics.length ? section('Diagnostics (attached)', diagnostics.map(([k, v]) => `${k}: ${v}`).join('\n')) : '',
        ].join('')
  const github = !posted
    ? ''
    : posted === 'private'
      ? 'Kept off GitHub by the sender.<br>'
      : posted === 'failed'
        ? 'The GitHub issue could not be opened.<br>'
        : `On GitHub: <a href="${escapeHtml(posted.url)}" style="color:${C.amber};text-decoration:none">#${posted.number}</a><br>`
  const reply = f.email
    ? `Reply to this email to answer ${escapeHtml(f.email)}.`
    : 'No email given: this person can’t be answered.'

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(`${kind}: ${title}`)}</title></head>
<body style="margin:0;padding:0;background:${C.ground}" bgcolor="${C.ground}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.ground}" style="background:${C.ground};font-family:${FONT}">
<tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
<tr><td style="padding:0 4px 24px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="vertical-align:middle"><img src="${LOGO_URL}" width="40" height="40" alt="Lithium" style="display:block;border:0"></td>
<td style="vertical-align:middle;padding-left:8px;font-size:20px;font-weight:600;letter-spacing:-.01em;color:${C.text}">Lithium</td>
</tr></table>
</td></tr>
<tr><td bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.border};border-radius:12px;padding:28px 28px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="font-size:13px;font-weight:600;color:${C.amber}">${kind}</td></tr>
<tr><td style="padding-top:6px;font-size:22px;line-height:1.3;font-weight:600;color:${C.text}">${escapeHtml(title)}</td></tr>
${sections}
</table>
</td></tr>
<tr><td style="padding:24px 4px 0;font-size:12px;line-height:1.7;color:${C.muted}">
${github}${reply}<br>
${source === 'app' ? 'Sent from the app' : `Sent from the form on <a href="https://lithium.stream" style="color:${C.amber};text-decoration:none">lithium.stream</a>`} · Ref ${escapeHtml(id)}
</td></tr>
</table>
</td></tr>
</table>
</body></html>
`
}
