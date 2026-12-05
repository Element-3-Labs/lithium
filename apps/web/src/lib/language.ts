import { LOCALES, localeName } from '@lithium/core'
import { session } from './session'

const device = () => (typeof navigator === 'undefined' ? 'en-US' : navigator.language)

/** The language the person speaks: what speech is recognized and spoken in (their profile's, else the device's). */
export const spokenLanguage = () => session.user.get()?.spoken_language || device()

/** The languages a person can choose, by name. */
export const localeChoices = LOCALES.map((tag) => ({ value: tag, label: localeName(tag) }))

/** The language of descriptions and metadata (their profile's, else the device's). */
export const contentLanguage = () => session.user.get()?.content_language || device()
