interface ImportMetaEnv {
  /** Lithium's TMDB key for Discover, set at build time (`apps/web/.env.local`, never committed). */
  readonly VITE_TMDB_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
