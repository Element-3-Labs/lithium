import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

// shortcut: placeholder domain, set the real one when it is bought.
export default defineConfig({
  site: 'https://lithium.example',
  integrations: [sitemap()],
  vite: {
    plugins: [tailwindcss()],
    // In `astro dev`, /api goes to the Pages Functions run by `pnpm dev:api` (donations, feedback).
    server: { proxy: { '/api': 'http://127.0.0.1:8788' } },
  },
})
