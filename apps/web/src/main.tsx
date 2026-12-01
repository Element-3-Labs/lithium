import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { router } from './router'
import { isDesktop } from './lib/desktop'
import { installTv } from './lib/tv'
import '@fontsource/space-grotesk/500.css'
import './styles.css'

installTv(() => history.back())
// Browsers follow the mouse's back and forward buttons; the desktop app's web view doesn't on
// macOS and Linux (WebKit). Windows' WebView2 does, so it's left alone there.
if (isDesktop && !navigator.userAgent.includes('Windows')) {
  addEventListener('mouseup', (event) => {
    if (event.button !== 3 && event.button !== 4) return
    event.preventDefault()
    if (event.button === 3) history.back()
    else history.forward()
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
