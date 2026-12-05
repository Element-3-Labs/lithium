import { toast } from 'sonner'
import { COMMAND_WORDS } from '@lithium/core'
import { recentTitles } from './commandPalette'
import { isDesktop } from './desktop'
import { libraries } from './libraries'
import { playlists } from './playlists'
import { setBringForward, setRecognizer, startListening, stopListening, voice } from './voice'
import { spokenLanguage } from './language'

const KEY = 'lithium-voice-shortcut'
/** The keys held to talk from any app (Tauri's names), and the label people see. */
export const SHORTCUTS = [
  { value: 'Alt+Space', label: '⌥ Space' },
  { value: 'Control+Alt+Space', label: '⌃ ⌥ Space' },
  { value: 'Shift+Alt+Space', label: '⇧ ⌥ Space' },
] as const

/** The key held to talk from any app, or `off`. */
export function voiceShortcut(): string {
  try {
    return localStorage.getItem(KEY) ?? 'Alt+Space'
  } catch {
    return 'Alt+Space'
  }
}

/** Sets (and applies) the key held to talk from any app, or `off`. */
export async function setVoiceShortcut(shortcut: string) {
  try {
    localStorage.setItem(KEY, shortcut)
  } catch {
    // Storage off: applied until the app restarts.
  }
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('voice_shortcut', { shortcut: shortcut === 'off' ? null : shortcut })
}

/**
 * The desktop app's voice: the Mac's own speech recognition, the voice key from any app, and a
 * small window showing what's heard while Lithium is behind other apps.
 */
export async function installDesktopVoice() {
  if (!isDesktop) return
  const [{ invoke }, { listen, emitTo }, { getCurrentWindow }] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/api/event'), import('@tauri-apps/api/window')])

  setRecognizer({
    start(onHeard, options) {
      let text = ''
      let finished = () => {}
      const final = new Promise<void>((resolve) => (finished = resolve))
      const stopHearing = listen<{ text: string; final: boolean; error?: string | null }>('voice-heard', ({ payload }) => {
        // Dictation off in macOS: the Speech framework needs it (System Settings → Keyboard → Dictation).
        // "No speech detected": nothing (more) was heard; what was heard before still counts.
        if (payload.error && !/no speech/i.test(payload.error)) toast.error(/dictation/i.test(payload.error) ? 'Lithium can’t understand speech while Dictation is off: turn it on in System Settings → Keyboard → Dictation.' : `Lithium couldn’t understand: ${payload.error}`)
        if (payload.text) text = payload.text
        onHeard(text)
        if (payload.final) finished()
      })
      const started = invoke<boolean>('voice_permission').then(async (granted) => {
        if (!granted) throw new Error('Lithium isn’t allowed to listen. Allow it under System Settings → Privacy & Security → Microphone and Speech Recognition.')
        if (!(await invoke<boolean>('voice_start', { language: spokenLanguage(), hints: options?.hints ?? expectedWords() }))) throw new Error('Lithium can’t listen: no microphone, or speech recognition is off for this language.')
      })
      void started.catch((e: Error) => {
        toast.error(e.message)
        voice.set(null)
        finished()
      })
      return {
        async stop() {
          if (!(await started.then(() => true, () => false))) return ''
          // The last word is often still being said as the key goes up.
          await new Promise((r) => setTimeout(r, 350))
          await invoke('voice_stop')
          await Promise.race([final, new Promise((r) => setTimeout(r, 1500))])
          void stopHearing.then((unlisten) => unlisten())
          return text
        },
        cancel() {
          void invoke('voice_cancel')
          void stopHearing.then((unlisten) => unlisten())
        },
      }
    },
  })

  const window = getCurrentWindow()
  setBringForward(() => void window.unminimize().then(() => window.show()).then(() => window.setFocus()))

  // The voice key held in any app.
  void setVoiceShortcut(voiceShortcut()).catch(() => {})
  void listen<boolean>('voice-key', ({ payload: pressed }) => (pressed ? startListening() : void stopListening()))

  // While Lithium is behind other apps: the small window shows what's heard, then goes.
  let shown = false
  voice.subscribe(() => {
    const now = voice.get()
    if (!shown && (!now || document.hasFocus())) return
    shown = !!now
    void invoke('voice_pill', { show: shown })
    void emitTo('voice', 'voice-pill', now)
  })
}

/** What the recognizer should expect: the commands, the libraries, playlists and recently opened titles (at most 100). */
function expectedWords(): string[] {
  const names = [...libraries.list.get().map((l) => l.name), ...Object.values(playlists.get()).flat().map((p) => p.name), ...recentTitles().map((t) => t.title)]
  return [...new Set([...COMMAND_WORDS, ...names])].slice(0, 100)
}
