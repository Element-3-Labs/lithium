// The splash in index.html: the animated logo's first frame (the poster), then after 1 s the video plays;
// at its end the splash goes, or once the app is ready (Root calls __appReady) if that comes later.
// 8 s at most, should the video not play. Under reduced motion it stays on the first frame and goes as
// soon as the app is ready.
(function () {
  var el = document.getElementById('splash')
  // The desktop's tray and voice windows are not app launches.
  if (/^\/(tray|voice)\b/.test(location.pathname)) return el.remove()
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches
  var video = el.querySelector('video')
  var played = still
  var ready = false
  function hide() {
    if (el.classList.contains('gone')) return
    el.classList.add('gone')
    setTimeout(function () { el.remove() }, still ? 0 : 200)
  }
  function check() { if (played && ready) hide() }
  window.__appReady = function () { ready = true; check() }
  function ended() { played = true; check() }
  if (!still) {
    video.addEventListener('ended', ended)
    video.addEventListener('error', ended)
    setTimeout(function () { video.play().catch(ended) }, 1000)
  }
  setTimeout(hide, 8000)
})()
