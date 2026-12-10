import { SHARE_URL, SPONSOR_PRESETS, type SponsorFrequency, sponsorUrl } from '@lithium/core'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { shareOpen, sponsorOpen } from '@/lib/sponsor'
import { colors, space, type } from '@/theme'
import { QrLink } from './QrLink'
import { Alert, Labelled } from './settings/Settings'
import { Button, Dialog, Field } from './ui'

const FREQUENCIES: { value: SponsorFrequency; label: string }[] = [
  { value: 'one-time', label: 'One time' },
  { value: 'recurring', label: 'Monthly' },
]

/**
 * Sponsor Lithium (web components/SponsorDialog.tsx): how often and how much, then GitHub Sponsors'
 * checkout. A TV can't open it: its QR code follows the choice, to finish on a phone.
 */
export function SponsorDialog() {
  const open = sponsorOpen.use()
  const [frequency, setFrequency] = useState<SponsorFrequency>('one-time')
  const [preset, setPreset] = useState('25')
  const [other, setOther] = useState('')
  useEffect(() => {
    if (!open) return
    setFrequency('one-time')
    setPreset('25')
    setOther('')
  }, [open])
  const checkout = sponsorUrl(preset === 'other' ? other : preset, frequency)
  // "Other" with nothing typed yet: the code waits, without an error.
  const waiting = preset === 'other' && !other.trim()

  return (
    <Dialog open={open} onClose={() => sponsorOpen.set(false)} title="Sponsor Lithium" description="Lithium is free and will stay free. Donations pay for development time, TVs and devices to test on, and app store fees. Give what feels right.">
      <Labelled label="How often">
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          {FREQUENCIES.map((f, i) => (
            <Button key={f.value} label={f.label} pressed={frequency === f.value} autoFocus={i === 0} onPress={() => setFrequency(f.value)} />
          ))}
        </View>
      </Labelled>
      <Labelled label="Amount, in US dollars">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {[...SPONSOR_PRESETS.map(String), 'other'].map((p) => (
            <Button key={p} label={p === 'other' ? 'Other' : p} pressed={preset === p} onPress={() => setPreset(p)} />
          ))}
        </View>
      </Labelled>
      {preset === 'other' && <Field label="Other amount, in US dollars" placeholder="Other amount" keyboardType="number-pad" value={other} onChangeText={setOther} />}
      {'url' in checkout ? <QrLink url={checkout.url} label="Scan to continue on GitHub Sponsors" /> : !waiting && <Alert>{checkout.error}</Alert>}
      {frequency === 'recurring' && <Text style={[type.bodySm, { textAlign: 'center', color: colors.muted }]}>Charged every month. Change or cancel it anytime on GitHub.</Text>}
      <Text style={[type.label, { fontWeight: '400', textAlign: 'center', color: colors.muted }]}>
        Donations go through GitHub Sponsors and need a GitHub account. You choose there whether your sponsorship is public or private; amounts are never shown. GitHub takes the payment, so Lithium never sees your card.
      </Text>
    </Dialog>
  )
}

/**
 * Share Lithium (web components/ShareDialog.tsx): its website's address and QR code, to send from a
 * phone. The web's Copy link and networks' share pages need a browser or a clipboard a TV doesn't have.
 */
export function ShareDialog() {
  const open = shareOpen.use()
  return (
    <Dialog open={open} onClose={() => shareOpen.set(false)} title="Share Lithium" description="Know someone who'd like their own media server? Send them Lithium's website.">
      <QrLink url={SHARE_URL} label="Lithium's website" />
    </Dialog>
  )
}
