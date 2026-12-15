import { storage } from './storage'
import { createStore } from './store'

/** The person's choice: the assistant's floating button shows (synced as `assistant_button`; web lib/assistant.ts). */
export const assistantButton = createStore(true)
export async function loadAssistantButton() {
  assistantButton.set((await storage.get('assistantButton').catch(() => null)) !== 'off')
}
export function setAssistantButton(on: boolean) {
  assistantButton.set(on)
  void storage.set('assistantButton', on ? 'on' : 'off').catch(() => {})
}
