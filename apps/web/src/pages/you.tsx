import { ArrowDownToLine, Bug, ChevronRight, Heart, Inbox, Info, Lightbulb, MonitorSmartphone, Repeat, Server, Settings, Share2 } from 'lucide-react'
import { type ComponentType, type ReactNode, useRef } from 'react'
import { useCanSwitchProfile } from '@/components/AppNav'
import { hubRow } from '@/components/hub/HubLibraries'
import UserAvatar from '@/components/UserAvatar'
import { openFeedback } from '@/lib/feedback'
import { openShare } from '@/lib/shareLithium'
import { canShare, canSponsor, openSponsor } from '@/lib/sponsor'
import { useTitle } from '@/lib/head'
import { Link } from '@/lib/nav'
import { catalog } from '@/lib/offline/catalog'
import { controlling, openRemote, otherApps, tooOld } from '@/lib/remote'
import { canRequest } from '@/lib/requests'
import { serverPath } from '@/lib/serverPaths'
import { useServers } from '@/lib/servers'
import { useAdministered, useSession } from '@/lib/session'
import { cn } from '@/lib/utils'

type Icon = ComponentType<{ className?: string }>

/** The phone's You tab: the person, their settings and places, and the servers they run. */
export default function Page() {
  useTitle('You · Lithium')
  const { user: active } = useSession()
  const servers = useServers()
  const user = active ?? servers[0]?.user ?? null
  const administered = useAdministered()
  const switchProfile = useCanSwitchProfile()
  const offline = catalog.use().roots.length > 0
  const others = otherApps.use()?.filter((a) => !tooOld(a))
  const held = controlling.use()
  const feedback = useRef<HTMLButtonElement>(null)
  const issue = useRef<HTMLButtonElement>(null)
  const sponsor = useRef<HTMLButtonElement>(null)
  const share = useRef<HTMLButtonElement>(null)

  return (
    <div className="flex flex-col gap-8">
      {user && (
        <header className="flex items-center gap-4">
          <UserAvatar name={user.display_name} seed={user.uid} url={user.avatar_url} size="md" />
          <h1 className="min-w-0 truncate text-3xl font-semibold tracking-tight">{user.display_name}</h1>
        </header>
      )}
      <ul className="flex flex-col gap-1" aria-label="You">
        <Row to="/settings" icon={Settings} arrival>
          Settings
        </Row>
        {servers.some(canRequest) && <Row to="/requests" icon={Inbox}>Requests</Row>}
        {offline && <Row to="/offline" icon={ArrowDownToLine}>Offline</Row>}
        {!!others?.length && (
          <li>
            <button type="button" className={cn(hubRow, 'w-full text-left', held && 'text-primary')} onClick={() => openRemote()}>
              <RowIcon icon={MonitorSmartphone} />
              <span className="min-w-0 flex-1 truncate font-medium">{held ? `Controlling ${held.device}` : 'Your other apps'}</span>
              {!held && <span className="text-muted-foreground tabular-nums">{others.length}</span>}
            </button>
          </li>
        )}
      </ul>

      {administered.length > 0 && (
        <section aria-labelledby="you-servers" className="flex flex-col gap-2">
          <h2 id="you-servers" className="px-3 text-sm font-medium text-muted-foreground">
            Servers you manage
          </h2>
          <ul className="flex flex-col gap-1">
            {administered.map((server) => (
              <Row key={server.key} to={serverPath(server.key, '')} icon={Server}>
                {server.name || 'Unnamed server'}
              </Row>
            ))}
          </ul>
        </section>
      )}

      <ul className="flex flex-col gap-1" aria-label="Feedback">
        <li>
          <button ref={feedback} type="button" className={cn(hubRow, 'w-full text-left')} onClick={() => openFeedback('feature', feedback.current)}>
            <RowIcon icon={Lightbulb} />
            <span className="font-medium">Request a feature</span>
          </button>
        </li>
        <li>
          <button ref={issue} type="button" className={cn(hubRow, 'w-full text-left')} onClick={() => openFeedback('issue', issue.current)}>
            <RowIcon icon={Bug} />
            <span className="font-medium">Declare an issue</span>
          </button>
        </li>
      </ul>

      <ul className="flex flex-col gap-1" aria-label="About">
        {canSponsor() && (
          <li>
            <button ref={sponsor} type="button" className={cn(hubRow, 'w-full text-left')} onClick={() => openSponsor(sponsor.current)}>
              <RowIcon icon={Heart} />
              <span className="font-medium">Sponsor Lithium</span>
            </button>
          </li>
        )}
        {canShare() && (
          <li>
            <button ref={share} type="button" className={cn(hubRow, 'w-full text-left')} onClick={() => openShare(share.current)}>
              <RowIcon icon={Share2} />
              <span className="font-medium">Share Lithium</span>
            </button>
          </li>
        )}
        <Row to="/about" icon={Info}>
          About {__APP_VERSION__}
        </Row>
        {switchProfile && <Row to="/profiles" icon={Repeat}>Switch profile</Row>}
      </ul>
    </div>
  )
}

function RowIcon({ icon: Icon }: { icon: Icon }) {
  return (
    <span className="grid size-10 flex-none place-items-center rounded-md bg-surface-raised text-muted-foreground">
      <Icon className="size-5" />
    </span>
  )
}

function Row({ to, icon, arrival, children }: { to: string; icon: Icon; arrival?: boolean; children: ReactNode }) {
  return (
    <li>
      <Link to={to} className={hubRow} data-arrival={arrival || undefined}>
        <RowIcon icon={icon} />
        <span className="min-w-0 flex-1 truncate font-medium">{children}</span>
        <ChevronRight className="size-5 flex-none text-muted-foreground" aria-hidden />
      </Link>
    </li>
  )
}
