import { useEffect } from 'react'

/** Sets the document title while the page is shown (Nuxt's `useHead({ title })`). */
export function useTitle(title: string | undefined) {
  useEffect(() => {
    if (title) document.title = title
  }, [title])
}
