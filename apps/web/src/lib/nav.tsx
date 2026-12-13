import { type ComponentProps, forwardRef } from 'react'
import { Link as RouterLink, type NavigateOptions, type To, useNavigate } from 'react-router'

/** A link (pages change at once: a cross-fade made each page change wait for it; phones slide them, PageStack). */
export const Link = forwardRef<HTMLAnchorElement, ComponentProps<typeof RouterLink>>(function Link(props, ref) {
  return <RouterLink ref={ref} {...props} />
})

/** `navigate` (see `Link`). */
export function useNav() {
  const navigate = useNavigate()
  return (to: To, options?: NavigateOptions) => navigate(to, options)
}

// TV apps that load the UI from files (Tizen, webOS, Xbox's packaged folder) open `…/index.html`
// and have no server to answer other paths: routes live in the hash there.
export const fromFiles = location.protocol === 'file:' || location.pathname.endsWith('/index.html')

/** Reloads the app on Home (after signing in or switching profile): `/` would leave a build opened from files. */
export function reloadHome() {
  if (!fromFiles) return location.assign('/')
  location.hash = '/'
  location.reload()
}
