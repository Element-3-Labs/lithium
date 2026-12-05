import { registerPlugin } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'
import { toast } from 'sonner'
import { shell } from './connection'
import { setRecognizer } from './voice'
import { spokenLanguage } from './language'

type Heard = { text: string; final: boolean; error?: string }
type SpeechPlugin = {
  available(): Promise<{ value: boolean }>
  start(options: { language: string }): Promise<void>
  stop(): Promise<void>
  cancel(): Promise<void>
  speak(options: { text: string; language: string }): Promise<void>
  addListener(event: 'heard', listener: (heard: Heard) => void): Promise<PluginListenerHandle>
}

/** The Android app's speech plugin: recognition and text-to-speech. */
export const speech = shell()?.platform === 'android' ? registerPlugin<SpeechPlugin>('Speech') : null

/** The Android app: the device's speech recognition (Android TV, Google TV), for dictation and voice commands. */
export async function installAndroidVoice() {
  if (!speech) return
  if (!(await speech.available().then(({ value }) => value, () => false))) return

  setRecognizer({
    start(onHeard) {
      let text = ''
      let finished = () => {}
      const final = new Promise<void>((resolve) => (finished = resolve))
      const hearing = speech.addListener('heard', (heard) => {
        if (heard.error) toast.error(heard.error)
        // The final answer can be empty (silence at the end): the words heard before still count.
        if (heard.text) text = heard.text
        onHeard(text)
        if (heard.final) finished()
      })
      const started = hearing.then(() => speech.start({ language: spokenLanguage() }))
      void started.catch((e: Error) => {
        toast.error(e.message)
        finished()
      })
      const unlisten = () => void hearing.then((handle) => handle.remove())
      return {
        async stop() {
          if (!(await started.then(() => true, () => false))) return text
          await speech.stop()
          await Promise.race([final, new Promise((r) => setTimeout(r, 1500))])
          unlisten()
          return text
        },
        cancel() {
          void speech.cancel()
          unlisten()
        },
      }
    },
  })
}
