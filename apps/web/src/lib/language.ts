import { session } from './session'

const device = () => (typeof navigator === 'undefined' ? 'en-US' : navigator.language)

/** The language the person speaks: what speech is recognized and spoken in (their profile's, else the device's). */
export const spokenLanguage = () => session.user.get()?.spoken_language || device()

/** The language of descriptions and metadata (their profile's, else the device's). */
export const contentLanguage = () => session.user.get()?.content_language || device()
