interface ImportMetaEnv {
  /** Lithium's TMDB key for Discover, set at build time (`apps/web/.env.local`, never committed). */
  readonly VITE_TMDB_KEY?: string
  /** Where feedback goes; defaults to lithium.stream (set it to a local `wrangler pages dev` to test). */
  readonly VITE_FEEDBACK_URL?: string
}

/** The app's release version, from the root Cargo.toml at build time. */
declare const __APP_VERSION__: string
/** The short commit and the time (ISO) this build was made. */
declare const __APP_COMMIT__: string
declare const __APP_BUILT__: string

interface ImportMeta {
  readonly env: ImportMetaEnv
}
