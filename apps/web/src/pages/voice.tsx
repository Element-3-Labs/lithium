import { Mic } from 'lucide-react'
import { useEffect, useState } from 'react'

export const layout = 'none'

/** The desktop app's small window over other apps: what's heard while Lithium is behind. */
export default function VoiceWindow() {
  const [now, setNow] = useState<{ listening: boolean; heard: string } | null>(null)
  // Only the voice window shows this page; elsewhere (opened by mistake) it's Home.
  useEffect(() => {
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().label !== 'voice' && location.replace('/'), () => location.replace('/'))
  }, [])
  useEffect(() => {
    let stop: (() => void) | undefined
    void import('@tauri-apps/api/event').then(({ listen }) => listen<{ listening: boolean; heard: string } | null>('voice-pill', ({ payload }) => setNow(payload)).then((unlisten) => (stop = unlisten)))
    return () => stop?.()
  }, [])
  return (
    <div role="status" aria-live="polite" className="flex h-dvh items-center gap-3 overflow-hidden bg-surface-raised px-5 text-[0.95rem]">
      <Mic className={now?.listening ? 'size-5 flex-none animate-pulse text-primary motion-reduce:animate-none' : 'size-5 flex-none text-muted-foreground'} aria-hidden="true" />
      <span className="truncate">{now?.heard || (now?.listening ? 'Listening… release to go' : '')}</span>
    </div>
  )
}
