import { VoiceProgress } from '@/components/VoicePill'
import type { VoiceState } from '@/lib/voice'
import { useEffect, useState } from 'react'

export const layout = 'none'

/** The desktop app's small window over other apps: what's heard while Lithium is behind. */
export default function VoiceWindow() {
  const [now, setNow] = useState<VoiceState | null>(null)
  // Only the voice window shows this page; elsewhere (opened by mistake) it's Home.
  useEffect(() => {
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().label !== 'voice' && location.replace('/'), () => location.replace('/'))
  }, [])
  useEffect(() => {
    let stop: (() => void) | undefined
    void import('@tauri-apps/api/event').then(({ listen }) => listen<VoiceState | null>('voice-pill', ({ payload }) => setNow(payload)).then((unlisten) => (stop = unlisten)))
    return () => stop?.()
  }, [])
  return now ? <VoiceProgress state={now} className="h-dvh overflow-hidden bg-surface-raised px-5 text-[0.95rem]" /> : <div className="h-dvh bg-surface-raised" />
}
