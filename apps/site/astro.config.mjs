import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://lithium.stream',
  // The old API reference only redirects to its new pages.
  markdown: {
    shikiConfig: {
      // github-dark's comment grey (#6A737D) is under 4.5:1 on the code blocks' surface: a lighter grey.
      transformers: [{ span(node) { if (node.properties.style) node.properties.style = String(node.properties.style).replace('#6A737D', '#959DA5') } }],
    },
  },
  integrations: [sitemap({ filter: (page) => !page.endsWith('/docs/api/reference/') && !page.endsWith('/open/') })],
  vite: {
    plugins: [tailwindcss()],
    // In `astro dev`, /api goes to the Pages Functions run by `pnpm dev:api` (donations, feedback).
    server: { proxy: { '/api': 'http://127.0.0.1:8788' } },
  },
})
