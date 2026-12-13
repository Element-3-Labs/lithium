import { ArrowLeft } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { TAB_ROOTS } from '@/lib/pageStack'
import { goBack, useParentOf } from '@/lib/parentPage'
import { usePhone } from '@/lib/phone'


/** "← Back" to the page above (`goBack`), on every page but Home (and a phone's tab pages). */
export default function BackButton() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const phone = usePhone()
  const parent = useParentOf(pathname)
  if (!parent || (phone && TAB_ROOTS.includes(pathname))) return null
  return (
    <Button data-back variant="ghost" size="sm" className="-ml-3 mb-4 text-muted-foreground" onClick={() => goBack(pathname, navigate)}>
      <ArrowLeft /> Back
    </Button>
  )
}
