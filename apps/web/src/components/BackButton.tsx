import { ArrowLeft } from 'lucide-react'
import { useLocation } from 'react-router'
import { Button } from '@/components/ui/button'

/** "← Back" to the page before, on every page but Home, when the app has one to go back to. */
export default function BackButton() {
  const { pathname } = useLocation()
  // React Router numbers its history entries: 0 is the first page the app opened.
  const canGoBack = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0
  if (pathname === '/' || !canGoBack) return null
  return (
    <Button variant="ghost" size="sm" className="-ml-3 mb-4 text-muted-foreground" onClick={() => history.back()}>
      <ArrowLeft /> Back
    </Button>
  )
}
