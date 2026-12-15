// The splash in index.html: the animated logo's first frame (the poster), then after 1 s the video plays;
// at its end the splash goes, or once the app is ready (Root calls __appReady) if that comes later.
// Where the system refuses to play a video by itself (iOS in Low Power Mode), splash.webp, the same animation
// as an image, plays instead. 8 s at most, should neither play. Under reduced motion it stays on the first frame and goes as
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
  // splash.webp plays once, from when it shows: 61 frames of 66 ms (two of a 30 Hz screen's), and a little for a slow one.
  function playImage() {
    var image = new Image()
    image.onload = function () { video.replaceWith(image); setTimeout(ended, 61 * 66 + 250) }
    image.onerror = ended
    image.src = '/splash.webp'
  }
  // The iPhone app keeps its launch screen over the page until the first frame is drawn here.
  var launch = window.webkit && webkit.messageHandlers && webkit.messageHandlers.splashDrawn
  if (launch) {
    var first = new Image()
    first.onload = first.onerror = function () {
      requestAnimationFrame(function () { requestAnimationFrame(function () { launch.postMessage(null) }) })
    }
    first.src = video.poster
  }
  if (!still) {
    video.addEventListener('ended', ended)
    video.addEventListener('error', ended)
    setTimeout(function () { video.play().catch(function (e) { if (e.name === 'NotAllowedError') playImage(); else ended() }) }, 1000)
  }
  setTimeout(hide, 8000)
})()
