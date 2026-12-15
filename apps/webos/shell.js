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

// The remote's Back (461): a short press goes back in the UI (lithiumBack: a dialog closes first, then
// the page before; on Home, its top). Held 0.8 s, it quits the app.
var HOLD_MS = 800
var backTimer = null
var quit = false
addEventListener('keydown', function (event) {
  if (event.keyCode !== 461) return
  event.preventDefault()
  if (backTimer || quit) return
  backTimer = setTimeout(function () {
    backTimer = null
    quit = true
    window.close()
  }, HOLD_MS)
})
addEventListener('keyup', function (event) {
  if (event.keyCode !== 461) return
  event.preventDefault()
  // Quit already (or it failed): the next press starts again.
  if (!backTimer) return void (quit = false)
  clearTimeout(backTimer)
  backTimer = null
  window.lithiumBack && window.lithiumBack()
})
// Play/pause keys act like the space bar in the player.
addEventListener('keydown', function (event) {
  if ([415, 19].indexOf(event.keyCode) === -1) return
  document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
})
