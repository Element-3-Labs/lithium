import { type ComponentProps, forwardRef } from 'react'
import { Link as RouterLink, type NavigateOptions, type To, useNavigate } from 'react-router'

/** A link with the app's page transition (Nuxt's `<NuxtLink>` with view transitions on). */
export const Link = forwardRef<HTMLAnchorElement, ComponentProps<typeof RouterLink>>(function Link(props, ref) {
  return <RouterLink ref={ref} viewTransition {...props} />
})

/** `navigate` with the app's page transition (Nuxt's `navigateTo`). */
export function useNav() {
  const navigate = useNavigate()
  return (to: To, options?: NavigateOptions) => navigate(to, { viewTransition: true, ...options })
}
