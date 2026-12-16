import { AI_CONSENT } from '@lithium/core'
import { View } from 'react-native'
import { QrLink } from '@/components/QrLink'
import { Button, Dialog } from '@/components/ui'
import { consentAsked } from '@/lib/aiConsent'
import { px, space } from '@/theme'

/** Asks before the first question goes to an AI model (web AiConsentDialog), mounted once in the shell. */
export function AiConsentDialog() {
  const asked = consentAsked.use()
  return (
    <Dialog open={!!asked} onClose={() => asked?.answer(false)} title={AI_CONSENT.title(asked?.model ?? 'the AI model')} description={`${AI_CONSENT.body} ${AI_CONSENT.withdraw}`} width={px(720)}>
      <QrLink url="https://lithium.stream/privacy/" label="Privacy policy" size={px(112)} />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space[2] }}>
        <Button label="Don’t send" autoFocus onPress={() => asked?.answer(false)} />
        <Button primary label="Allow" onPress={() => asked?.answer(true)} />
      </View>
    </Dialog>
  )
}
