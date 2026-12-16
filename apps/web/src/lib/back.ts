/** The current history entry's index (React Router numbers them from the app's first page in this tab). */
export const currentIdx = () => (history.state as { idx?: number } | null)?.idx

/**
 * Back retraces the pages the person visited: the one before in this session, else Home (the app
 * opened straight onto a page). Returns false on Home and in the desktop's tray window (a view of
 * its own, which must never turn into the app), where there's nowhere to go.
 */
export function goBack(pathname: string, navigate: (to: string, options: { replace: true }) => void): boolean {
  if (pathname === '/tray') return false
  if ((currentIdx() ?? 0) > 0) {
    history.back()
    return true
  }
  if (pathname === '/') return false
  navigate('/', { replace: true })
  return true
}

/** Whether Back goes anywhere from `pathname` (the Back button shows): everywhere but Home and the tray window. */
export const canGoBack = (pathname: string) => pathname !== '/' && pathname !== '/tray'
