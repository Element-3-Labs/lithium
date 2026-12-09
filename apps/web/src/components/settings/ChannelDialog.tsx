import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Bell, Hash, Mail, MessageCircle, MessageSquare, Monitor, Send, Webhook } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import Choice from '@/components/Choice'
import SecretField from '@/components/SecretField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { type Form, type Kind, KINDS, kindOf, serverKindOf } from '@/lib/channels'
import { api } from '@/lib/connection'
import { useAdvanced } from '@/lib/session'

export const ICONS: Record<string, typeof Bell> = { device: Monitor, telegram: Send, discord: MessageSquare, slack: Hash, email: Mail, ntfy: Bell, webhook: Webhook, whatsapp: MessageCircle }

/** A channel's name and the fields of its kind (a server channel's, with `server`); expert ones behind Advanced. */
export function Fields({ kind, form, setForm, saved, server = false }: { kind: Kind; form: Form; setForm: (form: Form) => void; saved: boolean; server?: boolean }) {
  const [advanced] = useAdvanced()
  const fields = (server ? serverKindOf(kind) : kindOf(kind))?.fields.filter((f) => advanced || !f.advanced) ?? []
  return (
    <>
      <div className="flex flex-col gap-2">
        <label htmlFor={`channel-${kind}-name`} className="text-sm font-medium">
          Name <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Input id={`channel-${kind}-name`} value={form.name ?? ''} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={kindOf(kind)?.label} />
      </div>
      {fields.map((field) => (
        <div key={field.name} className="flex flex-col gap-2">
          <label htmlFor={`channel-${kind}-${field.name}`} className="text-sm font-medium">
            {field.label} {field.optional && <span className="font-normal text-muted-foreground">(optional)</span>}
          </label>
          {field.name === 'group' ? (
            <GroupField id={`channel-${kind}-group`} form={form} setForm={setForm} />
          ) : field.secret ? (
            <SecretField
              id={`channel-${kind}-${field.name}`}
              value={form.secret ?? ''}
              onChange={(secret) => setForm({ ...form, secret })}
              saved={saved}
              what={field.label}
              placeholder={field.placeholder}
            />
          ) : (
            <Input
              id={`channel-${kind}-${field.name}`}
              value={form[field.name] ?? ''}
              onChange={(e) => setForm({ ...form, [field.name]: e.target.value })}
              placeholder={field.placeholder}
              required={!field.optional}
              autoComplete="off"
              type={field.name === 'phone' ? 'tel' : undefined}
            />
          )}
        </div>
      ))}
    </>
  )
}

/** One of the linked WhatsApp number's groups; picking one names the channel after it, unless named. */
function GroupField({ id, form, setForm }: { id: string; form: Form; setForm: (form: Form) => void }) {
  const [groups, setGroups] = useState<Schemas['WhatsAppGroup'][] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    unwrap(api().GET('/api/v1/server/whatsapp/groups'))
      .then(setGroups)
      .catch((e: Error) => setError(e.message))
  }, [])
  if (error) return <p className="text-sm text-danger">{error}</p>
  if (!groups) return <p className="text-sm text-muted-foreground">Asking WhatsApp for the groups…</p>
  if (!groups.length) return <p className="text-sm text-muted-foreground">The linked number is in no group yet: add it to one in WhatsApp.</p>
  const names = Object.fromEntries(groups.map((g) => [g.id, g.name]))
  return (
    <Choice
      id={id}
      value={form.group ?? ''}
      options={groups.map((g) => ({ value: g.id, label: g.name }))}
      onChange={(group) => setForm({ ...form, group, name: !form.name || Object.values(names).includes(form.name) ? names[group] : form.name })}
      placeholder="Pick a group"
      required
    />
  )
}

/**
 * Picks a kind of channel, then asks for its fields; `onAdd` saves it (and throws to say why not).
 * `unready`: kinds that can't be chosen yet, and why; `server`: a server channel's fields.
 */
export function AddChannel({
  kinds,
  unready,
  server = false,
  onClose,
  onAdd,
}: {
  kinds: (typeof KINDS)[number][]
  unready: Partial<Record<Kind, string>>
  server?: boolean
  onClose: () => void
  onAdd: (kind: Kind, form: Form) => Promise<void>
}) {
  const [kind, setKind] = useState<Kind | null>(null)
  const [form, setForm] = useState<Form>({})
  const [busy, setBusy] = useState(false)

  async function add(chosen: Kind, form: Form) {
    setBusy(true)
    try {
      await onAdd(chosen, form)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const chosen = kind ? (server ? serverKindOf(kind) : kindOf(kind)) : null
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{chosen ? chosen.label : 'Add a channel'}</DialogTitle>
          <DialogDescription>{chosen ? chosen.how : 'Where should notifications go?'}</DialogDescription>
        </DialogHeader>
        {!chosen ? (
          <ul className="flex flex-col gap-1">
            {kinds.map((k) => {
              const Icon = ICONS[k.kind] ?? Bell
              const off = unready[k.kind]
              return (
                <li key={k.kind}>
                  <button
                    type="button"
                    disabled={Boolean(off) || busy}
                    onClick={() => (k.kind === 'device' ? void add('device', {}) : setKind(k.kind))}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left hover:bg-foreground/5 focus-visible:outline-3 focus-visible:outline-ring disabled:opacity-50"
                  >
                    <Icon className="size-5 text-muted-foreground" aria-hidden />
                    <span>
                      <span className="block">{k.label}</span>
                      {off && <span className="block text-sm text-muted-foreground">{off}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              void add(chosen.kind, form)
            }}
          >
            <Fields kind={chosen.kind} form={form} setForm={setForm} saved={false} server={server} />
            <div className="flex justify-between gap-3">
              <Button type="button" variant="ghost" onClick={() => setKind(null)}>
                Back
              </Button>
              <Button type="submit" disabled={busy}>
                Add
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
