// Samsung TV (Tizen) shell: runs before the web UI. Marks the platform, maps the remote, fills API gaps.
window.lithiumShell = { platform: 'tizen', tv: true }

// Chromium 94 lacks AbortSignal.timeout (used to check server addresses).
if (!AbortSignal.timeout) {
  AbortSignal.timeout = function (ms) {
    var controller = new AbortController()
    setTimeout(function () { controller.abort() }, ms)
    return controller.signal
  }
}

// Media keys reach the page only once registered. Back (10009) always does.
try {
  ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind'].forEach(function (key) {
    tizen.tvinputdevice.registerKey(key)
  })
} catch (e) {
  // Not on a TV (e.g. the emulator without the privilege): arrows and Back still work.
}

addEventListener('keydown', function (event) {
  if (event.keyCode !== 10009) return
  event.preventDefault()
  // Back goes up one level; at home it leaves the app.
  var path = location.hash.replace(/^#/, '') || '/'
  if (path === '/' || path === '/connect' || path === '/login') {
    try { tizen.application.getCurrentApplication().exit() } catch (e) { window.close() }
  } else {
    // As Escape from the focused element, so open dialogs and menus close first.
    ;(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  }
})
// Play/pause keys act like the space bar in the player.
addEventListener('keydown', function (event) {
  if ([10252, 415, 19].indexOf(event.keyCode) === -1) return
  document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
})
