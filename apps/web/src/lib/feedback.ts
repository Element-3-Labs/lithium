import type { Platform } from '@lithium/core'
import { shell } from './connection'

export const FEEDBACK_URL = import.meta.env.VITE_FEEDBACK_URL ?? 'https://lithium.stream/api/app-feedback'

/** Where an issue happens, as the feedback form's "Where?" list names it. */
export function feedbackPlatform(current = shell(), ua = navigator.userAgent): Platform {
  switch (current?.platform) {
    case undefined:
      return 'Web browser'
    case 'desktop':
      return /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : 'Linux'
    // Amazon's Fire TV models all start with AFT.
    case 'android':
      return /\bAFT/.test(ua) ? 'Fire TV' : 'Android TV / Google TV'
    case 'tizen':
      return 'Samsung TV'
    case 'webos':
      return 'LG TV'
    case 'xbox':
      return 'Xbox'
  }
}
