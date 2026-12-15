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

// The remote's Back (10009): a short press goes back in the UI (lithiumBack: a dialog closes first, then
// the page before; on Home, its top). Held 0.8 s, it quits the app.
var HOLD_MS = 800
var backTimer = null
var quit = false
addEventListener('keydown', function (event) {
  if (event.keyCode !== 10009) return
  event.preventDefault()
  if (backTimer || quit) return
  backTimer = setTimeout(function () {
    backTimer = null
    quit = true
    try { tizen.application.getCurrentApplication().exit() } catch (e) { window.close() }
  }, HOLD_MS)
})
addEventListener('keyup', function (event) {
  if (event.keyCode !== 10009) return
  event.preventDefault()
  // Quit already (or it failed): the next press starts again.
  if (!backTimer) return void (quit = false)
  clearTimeout(backTimer)
  backTimer = null
  window.lithiumBack && window.lithiumBack()
})
// Play/pause keys act like the space bar in the player.
addEventListener('keydown', function (event) {
  if ([10252, 415, 19].indexOf(event.keyCode) === -1) return
  document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
})
