import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { router } from './router'
import { isDesktop } from './lib/desktop'
import { installTv } from './lib/tv'
import { installBleedDim } from './lib/bleedDim'
import { installSmoothScroll } from './lib/smoothScroll'
import { playerToggle } from './lib/queue'
import '@fontsource/space-grotesk/500.css'
import './styles.css'

installTv(() => history.back())
// The Mac app draws under its own title bar (the window buttons float over the sidebar): see styles.css.
if (isDesktop && navigator.userAgent.includes('Mac')) document.documentElement.classList.add('mac-app')
installBleedDim()
installSmoothScroll()
// Space never scrolls the page: where it doesn't press a control or type, it plays or pauses
// what's playing (the player handles it first while focus is inside it).
addEventListener('keydown', (event) => {
  if (event.key !== ' ' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, input, textarea, select, summary, [contenteditable="true"], [role="button"], [role="checkbox"], [role="switch"], [role="radio"], [role="option"], [role="menuitem"], [role="tab"], [role="slider"]')) return
  event.preventDefault()
  if (!event.repeat) playerToggle.current?.()
})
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
