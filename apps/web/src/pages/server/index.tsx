import { ChevronRight, Server } from 'lucide-react'
import { Navigate } from 'react-router'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { serverPath } from '@/lib/serverPaths'
import { useAdministered } from '@/lib/session'

const roleLabel = { owner: 'Owner', admin: 'Manages', user: 'Watches' } as const

/** The Server menu: straight to the one server the person administers, or a choice between several. */
export default function Page() {
  useTitle('Server · Lithium')
  const administered = useAdministered()
  if (administered.length === 0) return <Navigate to="/" replace />
  if (administered.length === 1) return <Navigate to={serverPath(administered[0]!.key, '/libraries')} replace />

  return (
    <div className="flex max-w-2xl flex-col gap-10">
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Server</h1>
        <p className="mt-2 text-muted-foreground">Choose the server to manage. Each one keeps its own libraries, people and settings.</p>
      </header>
      <ul className="flex flex-col gap-2">
        {administered.map((s) => (
          <li key={s.key}>
            <Link
              to={serverPath(s.key, '/libraries')}
              className="flex items-center gap-4 rounded-xl bg-surface px-5 py-4 transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised"
            >
              <Server className="size-5 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.name || 'Unnamed server'}</span>
                <span className="block text-sm text-muted-foreground">{s.user ? roleLabel[s.user.role] : ''}</span>
              </span>
              <ChevronRight className="size-5 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
