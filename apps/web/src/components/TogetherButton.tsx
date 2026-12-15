import type { Schemas } from '@lithium/api-client'
import { togetherMembers, unwrap } from '@lithium/core'
import { LoaderCircle, LogOut, Send, UsersRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api } from '@/lib/servers'
import { leaveTogether, together } from '@/lib/together'

/** In the player, while its title is watched together: who's in, the code, invite someone, leave. */
export default function TogetherButton({ server, itemId }: { server: string; itemId: number }) {
  const current = together.use()
  const [invitees, setInvitees] = useState<Schemas['Invitee'][] | null>(null)
  const shown = !!current && current.server === server && current.group.item_id === itemId
  // Loaded once the group shows, not when the menu opens: a remote's Enter on Invite → first name
  // would otherwise land while the submenu still says Loading…, and focus nothing.
  useEffect(() => {
    if (shown && !invitees) void unwrap(api(server).GET('/api/v1/together/invitees')).then(setInvitees, () => setInvitees([]))
  }, [shown, invitees, server])
  if (!current || current.server !== server || current.group.item_id !== itemId) return null
  const { group, me } = current
  const waitingFor = group.members.filter((m) => m.buffering && m.key !== me).map((m) => m.name)

  async function invite(person: Schemas['Invitee']) {
    try {
      await unwrap(api(server).POST('/api/v1/together/{code}/invite', { params: { path: { code: group.code } }, body: { user_id: person.id } }))
      toast.success(`${person.name} is invited.`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label={`Watching together with ${togetherMembers(group, me)}`} title="Watching together" className="w-auto gap-2 px-2 text-primary hover:text-primary">
          {waitingFor.length ? <LoaderCircle className="size-5 animate-spin" /> : <UsersRound className="size-5" />}
          <span className="text-sm font-medium tabular-nums">{group.members.length}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="min-w-72">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-muted-foreground">Code to join</span>
          <span className="block font-mono text-lg font-semibold tracking-widest">{group.code}</span>
        </DropdownMenuLabel>
        <DropdownMenuLabel className="font-normal text-muted-foreground">
          {togetherMembers(group, me)}
          {waitingFor.length > 0 && <span className="block">Waiting for {waitingFor.join(', ')}…</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Send /> Invite
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {!invitees ? (
              <DropdownMenuItem disabled>Loading…</DropdownMenuItem>
            ) : invitees.length === 0 ? (
              <DropdownMenuItem disabled>No one else on this server: share the code</DropdownMenuItem>
            ) : (
              invitees.map((person) => (
                <DropdownMenuItem key={person.id} onSelect={() => void invite(person)}>
                  {person.name}
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={() => void leaveTogether()}>
          <LogOut /> Leave the group
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
