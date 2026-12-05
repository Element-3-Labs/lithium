import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { router } from './router'
import { externalLink, isDesktop } from './lib/desktop'
import { installTv } from './lib/tv'
import { installDiagnostics } from './lib/diagnosticsLog'
import { installBleedDim } from './lib/bleedDim'
import { installSmoothScroll } from './lib/smoothScroll'
import { installFloatingUi } from './lib/floatingUi'
import { installPageMemory } from './lib/remember'
import '@fontsource/space-grotesk/500.css'
import './styles.css'

installTv(() => history.back())
// The Mac app draws under its own title bar (the window buttons float over the sidebar): see styles.css.
// First, so errors while the app starts are recorded for issue reports.
installDiagnostics()
if (isDesktop && navigator.userAgent.includes('Mac')) document.documentElement.classList.add('mac-app')
installBleedDim()
installSmoothScroll()
installFloatingUi()
installPageMemory(router)
// No browser right-click menu: the app's own menus (items) replace it. Text fields and selected
// text keep it, for copy and paste. Our menus open from their own handlers before this runs.
addEventListener('contextmenu', (event) => {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, [contenteditable="true"]') || !getSelection()?.isCollapsed) return
  event.preventDefault()
})
// Browsers follow the mouse's back and forward buttons and the history shortcuts; the desktop
// app's web view doesn't. macOS's WebKit never hands those buttons to the page (the app catches
// them natively); Linux's does; Windows' WebView2 follows them itself.
if (isDesktop) {
  // The web view opens no new windows: links to other sites go to the default browser.
  addEventListener('click', (event) => {
    const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    const url = link && !event.defaultPrevented ? externalLink(link.href, location.origin) : null
    if (!url) return
    event.preventDefault()
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke('open_download', { url })).catch((e: unknown) => console.error('cannot open the link', e))
  })
  const mac = navigator.userAgent.includes('Mac')
  if (navigator.userAgent.includes('Linux')) {
    addEventListener('mouseup', (event) => {
      if (event.button !== 3 && event.button !== 4) return
      event.preventDefault()
      if (event.button === 3) history.back()
      else history.forward()
    })
  }
  addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement | null
    if (event.defaultPrevented || target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? '')) return
    // ⌘[ and ⌘] on macOS, Alt+← and Alt+→ elsewhere.
    const back = mac ? event.metaKey && event.key === '[' : event.altKey && event.key === 'ArrowLeft'
    const forward = mac ? event.metaKey && event.key === ']' : event.altKey && event.key === 'ArrowRight'
    if (!back && !forward) return
    event.preventDefault()
    if (back) history.back()
    else history.forward()
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
