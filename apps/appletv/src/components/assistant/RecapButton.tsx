import { unwrap } from '@lithium/core'
import { History } from 'lucide-react-native'
import { useState } from 'react'
import { ScrollView, Text } from 'react-native'
import { Button, Dialog } from '@/components/ui'
import { assistantInfo, assistantReady } from '@/lib/assistant'
import { mayUseAi } from '@/lib/aiConsent'
import { notice } from '@/lib/queue'
import { useSession } from '@/lib/session'
import { colors, px, type } from '@/theme'

/** "Previously on…" (web RecapButton): what happened up to where the person is, no further. */
export function RecapButton({ item, title }: { item: number; title: string }) {
  const { api, key } = useSession()
  assistantInfo.use()
  const [open, setOpen] = useState(false)
  const [recap, setRecap] = useState<{ text?: string; error?: string } | null>(null)
  if (!assistantReady(key)) return null
  async function show() {
    try {
      if (!(await mayUseAi(api, key))) return
    } catch (e) {
      return notice.set({ text: (e as Error).message, tone: 'error' })
    }
    setOpen(true)
    if (recap?.text) return
    setRecap(null)
    void unwrap(api.POST('/api/v1/assistant/recap', { body: { item_id: item } }))
      .then((r) => setRecap({ text: r.recap }))
      .catch((e: Error) => setRecap({ error: e.message }))
  }
  return (
    <>
      <Button large label="Previously on…" icon={<History size={px(20)} color={colors.foreground} />} onPress={() => void show()} />
      <Dialog open={open} onClose={() => setOpen(false)} title={`Previously on ${title}`} description="Up to where you are, nothing after." width={px(720)}>
        <ScrollView style={{ maxHeight: px(480) }}>
          <Text style={[type.body, { color: recap?.error ? colors.danger : recap ? colors.foreground : colors.muted }]}>{!recap ? 'Writing the recap…' : (recap.error ?? recap.text)}</Text>
        </ScrollView>
      </Dialog>
    </>
  )
}
