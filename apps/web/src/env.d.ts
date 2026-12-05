interface ImportMetaEnv {
  /** Lithium's TMDB key for Discover, set at build time (`apps/web/.env.local`, never committed). */
  readonly VITE_TMDB_KEY?: string
  /** Where feedback goes; defaults to lithium.stream (set it to a local `wrangler pages dev` to test). */
  readonly VITE_FEEDBACK_URL?: string
}

/** The app's release version, from the root Cargo.toml at build time. */
declare const __APP_VERSION__: string

interface ImportMeta {
  readonly env: ImportMetaEnv
}
