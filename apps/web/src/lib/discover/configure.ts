import { configureProviders } from '@lithium/core/src/discover/tmdb'
import { contentLanguage } from '../language'

// The providers' code is shared (@lithium/core); this app gives it its TMDB key and the person's language.
configureProviders({ tmdbKey: () => import.meta.env.VITE_TMDB_KEY || undefined, language: contentLanguage })
