import { sendFeedback, TEXT_MAX, TITLE_MAX } from '@lithium/core'
import { Check, ShieldCheck } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { useTheme } from '@/lib/artwork'
import { appVersion, buildReport, feedbackOpen } from '@/lib/feedback'
import { useSession } from '@/lib/session'
import { colors, px, radius, space, type } from '@/theme'
import { Muted, SwitchRow } from './settings/Settings'
import { Button, Dialog, Field, TextButton } from './ui'

const fresh = () => ({ title: '', description: '', what: '', email: '' })

/** "Request a feature" and "Declare an issue" (web components/FeedbackDialog.tsx): the website's form, sent from the app to the team. */
export function FeedbackDialog() {
  const open = feedbackOpen.use()
  const { api, server, user } = useSession()
  const theme = useTheme()
  const [form, setForm] = useState(fresh)
  const set = (patch: Partial<ReturnType<typeof fresh>>) => setForm((f) => ({ ...f, ...patch }))
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [includeReport, setIncludeReport] = useState(true)
  const [github, setGithub] = useState(true)
  const [showReport, setShowReport] = useState(false)
  /** Built when the dialog opens: what "See what's sent" shows is what's sent. */
  const [report, setReport] = useState<Record<string, unknown> | null>(null)

  useEffect(() => {
    if (!open) return
    setForm({ ...fresh(), email: user?.email ?? '' })
    setError('')
    setSent(false)
    setIncludeReport(true)
    setGithub(true)
    setShowReport(false)
    setReport(null)
    if (open !== 'issue') return
    let current = true
    void buildReport(api, server).then((r) => current && setReport(r))
    return () => void (current = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [open])
  const kind = open ?? 'feature'
  const close = () => feedbackOpen.set(null)
  const ready = kind === 'feature' ? !!form.title.trim() && !!form.description.trim() : !!form.what.trim()

  async function submit() {
    if (!ready) return setError('Fill in the fields above first.')
    setSending(true)
    setError('')
    const fields: Record<string, string> = kind === 'feature' ? { title: form.title, description: form.description } : { what: form.what, platform: 'Apple TV', version: appVersion() }
    const result = await sendFeedback({ kind, ...fields, email: form.email, github, ...(kind === 'issue' && includeReport && report && { diagnostics: report }) })
    setSending(false)
    if ('error' in result) setError(result.error)
    else setSent(true)
  }

  return (
    <Dialog open={!!open} onClose={close} title={sent ? 'Thanks, it reached the team' : kind === 'feature' ? 'Request a feature' : 'Declare an issue'} description={sent ? 'If you left your email, we’ll get back to you.' : kind === 'feature' ? 'Tell us what you’d like Lithium to do. It goes straight to the team.' : 'Something not working? Tell us what happened. Your device and app version are sent with it.'}>
      {sent ? (
        <View accessibilityRole="summary" style={{ alignItems: 'center', gap: space[3], paddingVertical: space[4] }}>
          <View style={{ width: px(48), height: px(48), borderRadius: 9999, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accent }}>
            <Check size={px(24)} color={theme.accentForeground} />
          </View>
          <Button label="Close" autoFocus onPress={close} />
        </View>
      ) : (
        <View style={{ gap: space[5] }}>
          {kind === 'feature' ? (
            <>
              <Field label="Title" value={form.title} onChangeText={(title) => set({ title })} maxLength={TITLE_MAX} placeholder="Lyrics while a song plays" autoCapitalize="sentences" autoCorrect hasTVPreferredFocus />
              <Field label="What would it do for you?" value={form.description} onChangeText={(description) => set({ description })} maxLength={TEXT_MAX} multiline autoCapitalize="sentences" autoCorrect />
            </>
          ) : (
            <Field label="What happened?" value={form.what} onChangeText={(what) => set({ what })} maxLength={TEXT_MAX} multiline autoCapitalize="sentences" autoCorrect hasTVPreferredFocus />
          )}
          <Field label="Your email (optional, if you’d like an answer)" value={form.email} onChangeText={(email) => set({ email })} maxLength={254} keyboardType="email-address" textContentType="emailAddress" />
          {kind === 'issue' && (
            <View style={{ gap: space[2] }}>
              <SwitchRow small title="Include diagnostics" on={includeReport} onChange={setIncludeReport} />
              <TextButton label={showReport ? 'Hide what’s sent' : 'See what’s sent'} expanded={showReport} onPress={() => setShowReport((s) => !s)} />
              <Muted>The app and device, what was playing, and the server’s state. Never passwords or what you typed elsewhere.</Muted>
              {showReport && (
                <View accessibilityLabel="Diagnostic report" style={{ borderRadius: radius.md, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, padding: space[3] }}>
                  <Text style={[type.label, { fontWeight: '400', color: colors.foreground }]}>{report ? JSON.stringify(report, null, 2) : '…'}</Text>
                </View>
              )}
            </View>
          )}
          {kind === 'issue' && (
            <View style={{ flexDirection: 'row', gap: space[3], borderRadius: radius.xl, backgroundColor: theme.surfaceRaised, padding: space[4] }}>
              <ShieldCheck size={px(16)} color={theme.accent} style={{ marginTop: px(2) }} />
              <Text style={[type.bodySm, { flex: 1, color: colors.muted }]}>
                <Text style={{ fontWeight: '500', color: colors.foreground }}>No private data is published online.</Text> Your email and the diagnostics are stored securely, and only the Lithium team can read them.
              </Text>
            </View>
          )}
          <View style={{ gap: space[2] }}>
            <SwitchRow small title="Post it on GitHub" on={github} onChange={setGithub} />
            <Muted>
              {!github
                ? 'Only the team will see it.'
                : kind === 'feature'
                  ? 'What you wrote becomes a public GitHub issue you can follow. Your email never does.'
                  : 'What you wrote, your device and app version become a public GitHub issue you can follow. Your email never does, and of the diagnostics only the app and server versions.'}
            </Muted>
          </View>
          {error ? (
            <Text accessibilityRole="alert" style={[type.bodySm, { color: colors.danger }]}>
              {error}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] }}>
            <Button primary label={sending ? 'Sending…' : 'Send'} disabled={sending} onPress={() => void submit()} />
            <Button ghost label="Cancel" onPress={close} />
            <Text style={[type.label, { fontWeight: '400', color: colors.muted, marginLeft: 'auto' }]}>Sent to the Lithium team at lithium.stream.</Text>
          </View>
        </View>
      )}
    </Dialog>
  )
}
