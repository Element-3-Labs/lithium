// LG TV (webOS) shell: runs before the web UI. Marks the platform, maps the remote, fills API gaps.
window.lithiumShell = { platform: 'webos', tv: true }

// Chromium 94 lacks AbortSignal.timeout (used to check server addresses).
if (!AbortSignal.timeout) {
  AbortSignal.timeout = function (ms) {
    var controller = new AbortController()
    setTimeout(function () { controller.abort() }, ms)
    return controller.signal
  }
}

addEventListener('keydown', function (event) {
  if (event.keyCode !== 461) return
  event.preventDefault()
  // Back goes up one level; at home it leaves the app.
  var path = location.hash.replace(/^#/, '') || '/'
  if (path === '/' || path === '/connect' || path === '/login') {
    window.close()
  } else {
    // As Escape from the focused element, so open dialogs and menus close first.
    ;(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  }
})
// Play/pause keys act like the space bar in the player.
addEventListener('keydown', function (event) {
  if ([415, 19].indexOf(event.keyCode) === -1) return
  document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
})
