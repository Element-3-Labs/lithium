import type { ViewInstance } from 'react-native'

/** Moves the remote's focus to a view. react-native-tvos gives every View this method; React Native's types (0.87 on) leave it out. */
export function requestTVFocus(view: ViewInstance | null | undefined) {
  ;(view as (ViewInstance & { requestTVFocus?: () => void }) | null | undefined)?.requestTVFocus?.()
}
