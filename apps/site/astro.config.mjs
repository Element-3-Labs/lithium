import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://lithium.stream',
  // The old API reference only redirects to its new pages.
  integrations: [sitemap({ filter: (page) => !page.endsWith('/docs/api/reference/') })],
  vite: {
    plugins: [tailwindcss()],
    // In `astro dev`, /api goes to the Pages Functions run by `pnpm dev:api` (donations, feedback).
    server: { proxy: { '/api': 'http://127.0.0.1:8788' } },
  },
})
