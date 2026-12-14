// The splash in index.html: the animated logo until the app is ready (Root calls __hideSplash), never longer than 2 s.
window.__hideSplash = function () {
  var el = document.getElementById('splash')
  if (!el || el.classList.contains('gone')) return
  el.classList.add('gone')
  setTimeout(function () { el.remove() }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400)
}
// The desktop's tray and voice windows are not app launches.
if (/^\/(tray|voice)\b/.test(location.pathname)) document.getElementById('splash').remove()
else {
  // Under reduced motion the logo stays still (the video's first frame).
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.querySelector('#splash video').play().catch(function () {})
  setTimeout(window.__hideSplash, 2000)
}
