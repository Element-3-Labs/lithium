import { type ComponentProps, forwardRef } from 'react'
import { isPhone } from '@/lib/phone'
import { Link as RouterLink, type NavigateOptions, type To, useNavigate } from 'react-router'

/** A link with the app's page transition: a quick cross-fade; at phone width the page stack slides instead. */
export const Link = forwardRef<HTMLAnchorElement, ComponentProps<typeof RouterLink>>(function Link(props, ref) {
  return <RouterLink ref={ref} viewTransition={!isPhone()} {...props} />
})

/** `navigate` with the app's page transition (see `Link`). */
export function useNav() {
  const navigate = useNavigate()
  return (to: To, options?: NavigateOptions) => navigate(to, { viewTransition: !isPhone(), ...options })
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
