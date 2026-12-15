// Xbox shell: runs before the web UI in every document. Marks the platform and maps the controller.
window.lithiumShell = { platform: 'xbox', tv: true }

function key(name) {
  ;(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
}

// B: a short press goes back in the UI (lithiumBack, from the web UI: a dialog closes first, then the
// page before; on Home, its top). Held 0.8 s, it quits the app (the host closes on "exit").
var HOLD_MS = 800
/** When B went down (0: up), and when it last did: the system's Back for the same press is ignored. */
var bDown = 0
var bLast = 0
var quit = false
function back() { window.lithiumBack && window.lithiumBack() }
// The system's Back (the host calls this): only when it isn't the B the controller loop already handles.
window.lithiumSystemBack = function () { if (Date.now() - bLast > 1500) back() }

// The controller through the Gamepad API: D-pad → arrows, A → activate, B → Back, menu → play/pause.
var held = {}
var BUTTONS = { 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight', 0: 'Enter', 1: 'Back', 9: ' ' }
function poll() {
  var pads = navigator.getGamepads ? navigator.getGamepads() : []
  for (var i = 0; i < pads.length; i++) {
    var pad = pads[i]
    if (!pad) continue
    for (var index in BUTTONS) {
      var pressed = pad.buttons[index] && pad.buttons[index].pressed
      var id = i + ':' + index
      var name = BUTTONS[index]
      if (name === 'Back') {
        if (pressed && !held[id]) bDown = bLast = Date.now()
        else if (pressed && bDown && !quit && Date.now() - bDown >= HOLD_MS) {
          quit = true
          window.chrome.webview.postMessage('exit')
        } else if (!pressed && held[id]) {
          if (!quit) back()
          bDown = 0
          bLast = Date.now()
          quit = false
        }
      } else if (pressed && !held[id]) {
        if (name === 'Enter' && document.activeElement && document.activeElement.click) document.activeElement.click()
        else key(name)
      }
      held[id] = pressed
    }
  }
  requestAnimationFrame(poll)
}
requestAnimationFrame(poll)
