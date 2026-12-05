// Analytics events. PostHog loads only after the visitor accepts (CookieBanner); until then, and
// for the rest of a visit after Decline, calls wait in PostHog's own queue and are never sent.
type Queue = unknown[] & { capture?: (event: string, props?: object, options?: object) => void; opt_out_capturing?: () => void }
declare global {
  interface Window {
    posthog?: Queue
  }
}

/** `leaving`: the click opens another page, so the event goes out with sendBeacon. */
export function track(event: string, props?: object, leaving = false) {
  const options = leaving ? { transport: 'sendBeacon' } : undefined
  const ph = (window.posthog ??= [] as Queue)
  if (ph.capture) ph.capture(event, props, options)
  else ph.push(['capture', event, props, options])
}
