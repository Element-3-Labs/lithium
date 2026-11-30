import tailwindcss from '@tailwindcss/vite'

// The web UI is a static SPA served by lithium-server; in dev, /api is proxied to a local server.
const server = process.env.LITHIUM_URL ?? 'http://localhost:8730'

export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  ssr: false,
  devtools: { enabled: false },
  // Page changes cross-fade, and a poster moves into its detail page (skipped with reduced motion).
  experimental: { viewTransition: true },
  modules: ['shadcn-nuxt'],
  css: ['~/assets/css/main.css'],
  shadcn: { prefix: '', componentDir: './app/components/ui' },
  app: {
    head: {
      title: 'Lithium',
      htmlAttrs: { lang: 'en', class: 'dark' },
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'color-scheme', content: 'dark' },
      ],
    },
  },
  vite: {
    plugins: [tailwindcss()],
    server: { proxy: { '/api': { target: server, changeOrigin: true, ws: true } } },
  },
  typescript: { strict: true },
  // SPA: nothing to prerender. Crawling wrote `/` and `/index.html` to the same file concurrently,
  // corrupting index.html in most builds; only the root shell is generated.
  nitro: { prerender: { crawlLinks: false, routes: ['/'], ignore: ['/index.html'] } },
})
