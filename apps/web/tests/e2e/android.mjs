// Drives the Android app's WebView over its page DevTools socket (WebView has no browser target).
// Usage (apps/android/README.md): the debug app running in an emulator, a server on the Mac's port 18800,
// `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`, then
// ANDROID_SDK=<the emulator's API level> OUT=<folder> node tests/e2e/android.mjs
import { writeFileSync } from 'node:fs'
const [target] = (await (await fetch('http://localhost:9333/json')).json()).filter((t) => t.type === 'page')
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pending = new Map()
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data)
  if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg)
}
const send = (method, params = {}) => new Promise((resolve) => { const n = ++id; pending.set(n, resolve); ws.send(JSON.stringify({ id: n, method, params })) })
async function js(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed')
  return r.result?.result?.value
}
async function until(expression, what, ms = 20000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (await js(expression)) return; await new Promise((r) => setTimeout(r, 300)) }
  throw new Error(`timed out: ${what}`)
}
// React inputs: set through the native setter, then an input event.
const fill = (label, value) => js(`(() => { const el = [...document.querySelectorAll('label')].find(l => l.textContent.trim() === ${JSON.stringify(label)}); const input = document.getElementById(el.htmlFor); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); })()`)
const click = (text) => js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}).click()`)
const step = (s) => console.log('•', s)

step('page ' + (await js('location.href')))
step('Capacitor native: ' + (await js('!!window.Capacitor?.isNativePlatform()')) + ', TV mode: ' + (await js("document.documentElement.classList.contains('tv')")))
await until(`document.body.innerText.includes('Welcome to Lithium')`, 'welcome screen')
// Below Android 17 the local network needs no permission: nothing asks, and 10.0.2.2 (a home address) connects.
const sdk = Number(process.env.ANDROID_SDK ?? 0)
const access = await js(`window.Capacitor.nativePromise('LocalNetwork', 'state', {}).then((r) => r.state)`)
step(`local network: ${access}`)
if (sdk && sdk < 37 && access !== 'granted') throw new Error(`asked for the local network below Android 17: ${access}`)
await js(`[...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith('Connect to a server')).click()`)
await until(`document.body.innerText.includes('Where is your server?')`, 'connect screen')
await fill('Server address', '10.0.2.2:18800'); await click('Connect')
await until(`document.body.innerText.includes('Sign in to') || !!document.querySelector('[role=dialog]')`, 'sign-in screen')
if (await js(`!!document.querySelector('[role=dialog]')`)) throw new Error('the local network explanation opened below Android 17')
step('connected to the host server')
await fill('Username', 'alex'); await fill('Password', 'a long password'); await click('Sign in')
await until(`location.pathname === '/' && !document.body.innerText.includes('Sign in to')`, 'home')
step('signed in with a token')
const caps = await js(`window.Capacitor.nativePromise('NativePlayer', 'capabilities', {})`)
step(`native capabilities: video ${caps.video_codecs.join(',')} · audio ${caps.audio_codecs.join(',')} · hdr ${caps.hdr} · ${caps.max_height}p`)
await until(`[...document.querySelectorAll('img')].some(i => i.src.startsWith('blob:') && i.naturalWidth > 0)`, 'artwork', 30000)
step('artwork loads with the token')
const shot = await send('Page.captureScreenshot', { format: 'png' })
writeFileSync(process.env.OUT + '/android-home.png', Buffer.from(shot.result.data, 'base64'))
console.log('✓ Android app works')
ws.close()
