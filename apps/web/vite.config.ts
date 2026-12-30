import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// A static SPA served by lithium-server; in dev, /api is proxied to a local server.
const server = process.env.LITHIUM_URL ?? 'http://localhost:8730'
// The release version (root Cargo.toml, bumped with every release): what feedback reports.
const version = /^version\s*=\s*"([^"]+)"/m.exec(readFileSync(new URL('../../Cargo.toml', import.meta.url), 'utf8'))?.[1] ?? 'unknown'
// The commit it was built from (CI sets GITHUB_SHA; a checkout asks git), for the About page.
const commit = (() => {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'unknown'
  }
})()

export default defineConfig(({ mode }) => ({
  // The car of “Night drive”.
  assetsInclude: ['**/*.glb'],
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(version), __APP_COMMIT__: JSON.stringify(commit), __APP_BUILT__: JSON.stringify(new Date().toISOString()) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5180, strictPort: true, proxy: { '/api': { target: server, changeOrigin: true, ws: true } } },
  test: { environment: 'happy-dom' },
  // `--mode file`: the build TV apps load from files (Tizen, webOS). Module scripts can't load from
  // file:// (null origin), so it is one classic script, with relative paths, for TV browsers from
  // 2023 on (Chromium 94: Tizen 7.0 and webOS 23).
  // `--mode server-app`: the Lithium Server app's window (apps/server-app), its own page.
  ...(mode === 'server-app' && {
    build: { outDir: 'dist-server-app', rolldownOptions: { input: 'server-app.html' } },
  }),
  ...(mode === 'file' && {
    base: './',
    build: {
      outDir: 'dist-file',
      target: 'chrome94',
      modulePreload: false,
      rolldownOptions: { output: { format: 'iife', codeSplitting: false } },
    },
  }),
}))
