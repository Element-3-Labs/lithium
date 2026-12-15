import { router } from 'expo-router'

/**
 * Back retraces the pages the person visited: the one before, else Home (the app opened straight
 * onto a page). False on Home, where there's nowhere to go (web lib/back.ts).
 */
export function goBack(pathname: string): boolean {
  if (router.canGoBack()) router.back()
  else if (pathname !== '/') router.replace('/')
  else return false
  return true
}
