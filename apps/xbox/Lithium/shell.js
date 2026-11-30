// Xbox shell: runs before the web UI in every document. Marks the platform and maps the controller.
window.lithiumShell = { platform: 'xbox', tv: true }

function key(name) {
  ;(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
}

// Back one level; from home, leave the app (the host closes on "exit").
window.lithiumBack = function () {
  var path = location.hash.replace(/^#/, '') || '/'
  if (path === '/' || path === '/connect' || path === '/login') window.chrome.webview.postMessage('exit')
  else key('Escape')
}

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
      if (pressed && !held[id]) {
        var name = BUTTONS[index]
        if (name === 'Back') window.lithiumBack()
        else if (name === 'Enter' && document.activeElement && document.activeElement.click) document.activeElement.click()
        else key(name)
      }
      held[id] = pressed
    }
  }
  requestAnimationFrame(poll)
}
requestAnimationFrame(poll)
