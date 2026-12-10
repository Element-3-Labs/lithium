import type { Schemas } from '@lithium/api-client'
import { languageName, plural, PREFERRED_LANGUAGES, sameLanguage } from '@lithium/core'

/** The languages to search in, by name (web components/SubtitleSearch.tsx). */
export const SUBTITLE_LANGUAGES = PREFERRED_LANGUAGES.map((code) => ({ value: code, label: languageName(code) ?? code })).sort((a, b) => a.label.localeCompare(b.label))

/** The language a search starts in: the person's subtitle language, else their audio's, else English. */
export const searchLanguage = (user: Pick<Schemas['User'], 'subtitle_language' | 'audio_language'> | null) => user?.subtitle_language || user?.audio_language || 'eng'

/** A result's details, after "Made for this file · " when it is: downloads, for the hard of hearing, foreign parts only. */
export const foundDetails = (found: Schemas['Found']) =>
  `${plural(found.downloads, 'download')}${found.hearing_impaired ? ' · for the hard of hearing' : ''}${found.forced ? ' · foreign parts only' : ''}`

/** The subtitle just added in `language`: the last external track in it, once the tracks reload (web `subtitleAdded`). */
export const addedSubtitle = (tracks: Schemas['SubtitleTrack'][], language: string) => tracks.filter((t) => t.external && sameLanguage(t.language, language)).at(-1)
