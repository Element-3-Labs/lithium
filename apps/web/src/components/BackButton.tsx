import { ArrowLeft } from 'lucide-react'
import { useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { usePhone } from '@/lib/phone'

/** The phone's tab pages: the tab bar is the way around them, not Back. */
const TAB_ROOTS = ['/', '/search', '/music', '/video', '/you']

/** "← Back" to the page before, on every page but Home (and a phone's tab pages), when the app has one to go back to. */
export default function BackButton() {
  const { pathname } = useLocation()
  const phone = usePhone()
  // React Router numbers its history entries: 0 is the first page the app opened.
  const canGoBack = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0
  if (pathname === '/' || (phone && TAB_ROOTS.includes(pathname)) || !canGoBack) return null
  return (
    <Button data-back variant="ghost" size="sm" className="-ml-3 mb-4 text-muted-foreground" onClick={() => history.back()}>
      <ArrowLeft /> Back
    </Button>
  )
}
