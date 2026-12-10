import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import SettingsCard, { CardIcon } from '@/components/SettingsCard'
import { activeKey, entry, useServers } from '@/lib/servers'

/** Where a setting applies. */
export type ScopeKind = 'device' | 'account' | 'everywhere'

/**
 * Where a setting applies: this device only, the person's account on the server shown, or the
 * person everywhere (kept on each of their servers, followed by every device).
 */
export function Scope({ of }: { of: ScopeKind }) {
  const several = useServers().length > 1
  const label = of === 'device' ? 'This device' : of === 'everywhere' ? 'You, on every device' : several ? `Your account · ${entry(activeKey())?.name || 'this server'}` : 'Your account'
  return <span className="rounded-full bg-surface-raised px-2.5 py-0.5 text-xs font-normal text-muted-foreground">{label}</span>
}

/**
 * One part of a settings page, as a card: its icon, name, where it applies and a one-line status;
 * it opens to what it does, then its settings. Place it in a `CardGrid`.
 */
export default function SettingsSection({
  icon: Icon,
  title,
  status,
  scope,
  description,
  warning,
  defaultOpen,
  onOpen,
  children,
}: {
  icon: LucideIcon
  title: string
  status: ReactNode
  scope?: ScopeKind
  description?: ReactNode
  warning?: boolean
  defaultOpen?: boolean
  /** Its settings live in a dialog: the card opens it instead of unfolding. */
  onOpen?: (opener: HTMLElement) => void
  children?: ReactNode
}) {
  return (
    <SettingsCard
      icon={
        <CardIcon>
          <Icon />
        </CardIcon>
      }
      title={title}
      badge={scope && <Scope of={scope} />}
      status={status}
      warning={warning}
      defaultOpen={defaultOpen}
      onOpen={onOpen}
    >
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
      {children}
    </SettingsCard>
  )
}
