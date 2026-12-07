import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/space-grotesk/500.css'
import '../styles.css'
import { App } from './App'

// In a plain browser while developing: stand-ins for the app's commands (see preview.ts).
if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)) await import('./preview')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
