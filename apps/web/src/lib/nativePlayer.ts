import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { Capabilities } from '@lithium/core'
import { appleMobile } from './capabilities'
import { shell } from './connection'
import { tvBrowser } from './tv'

/** ExoPlayer in the Android app (`apps/android`, NativePlayerPlugin.java). */
type NativePlayerPlugin = {
  capabilities(): Promise<Capabilities>
  /** `volume`: music's volume leveling cut, a factor up to 1. */
  play(options: { url: string; hls: boolean; start: number; title: string; subtitle?: string; subtitleLanguage?: string | null; volume?: number }): Promise<{
    position: number
    ended: boolean
    error?: string
    /** The error is the stream's (no answer, or the server no longer has it): it can be opened again. */
    lost?: boolean
  }>
  addListener(event: 'progress', listener: (event: { position: number }) => void): Promise<PluginListenerHandle>
}

/** The native player, inside the Android app only. */
export const nativePlayer = shell()?.platform === 'android' ? registerPlugin<NativePlayerPlugin>('NativePlayer') : null

/**
 * Whether ExoPlayer plays this: video always in the Android app; music only on a TV. On a phone or
 * tablet music plays in the web view, so it goes on in the background with the system's controls.
 */
export const playsNatively = (audioOnly: boolean) => !!nativePlayer && (!audioOnly || !!shell()?.tv)

/**
 * Whether two videos can play at once here, for the crossfade between videos: not where videos play
 * in the native player (Android), on a TV or in its browser (often one video decoder), or on an iPhone or iPad (no volume).
 */
export const twoVideos = () => !playsNatively(false) && !shell()?.tv && !tvBrowser(navigator.userAgent) && !appleMobile
