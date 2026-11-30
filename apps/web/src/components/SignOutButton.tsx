import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useNav } from '@/lib/nav'
import { servers } from '@/lib/servers'
import { signOut } from '@/lib/session'

/** Signs out of every server on this device; the servers stay listed for signing in again. */
export default function SignOutButton() {
  const navigate = useNav()
  return (
    <Button
      variant="outline"
      className="self-start"
      onClick={async () => {
        await Promise.all(servers.get().map((s) => signOut(s.key)))
        await navigate(servers.get().length ? '/login' : '/connect')
      }}
    >
      <LogOut className="size-4" /> Sign out
    </Button>
  )
}
