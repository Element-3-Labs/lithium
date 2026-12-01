// Props: `name`, `seed`, `url?`, `endpoint`, `onChanged?` (Vue `@changed`).
import { unwrap } from '@lithium/core'
import { ImageUp, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import UserAvatar from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/connection'

/** The endpoint is a runtime string; the client still carries the server address and token (apps). */
type RawClient = Record<'PUT' | 'DELETE', (path: string, init: { body?: File; bodySerializer?: (body: File) => File; headers?: Record<string, string> }) => Promise<{ data?: unknown; error?: unknown; response: Response }>>

/** Change or remove a profile photo. `endpoint` is `/api/v1/me/avatar` or `/api/v1/users/{id}/avatar`. */
export default function AvatarPicker({ name, seed, url = null, endpoint, onChanged }: { name: string; seed: string | number; url?: string | null; endpoint: string; onChanged?: () => void }) {
  // Without an upload the server falls back to the email's Gravatar: nothing to remove.
  const uploaded = !!url && !url.endsWith('v=gravatar')
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  async function send(method: 'PUT' | 'DELETE', file?: File) {
    setBusy(true)
    try {
      const client = api() as unknown as RawClient
      await unwrap(client[method](endpoint, file ? { body: file, bodySerializer: (body) => body, headers: { 'Content-Type': file.type } } : {}))
      onChanged?.()
      toast.success(method === 'PUT' ? 'Photo updated.' : 'Photo removed.')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-5">
      <UserAvatar name={name} seed={seed} url={url} size="lg" />
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void send('PUT', file)
          }}
        />
        <Button type="button" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
          <ImageUp /> {uploaded ? 'Change photo' : 'Add a photo'}
        </Button>
        {uploaded && (
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void send('DELETE')}>
            <Trash2 /> Remove
          </Button>
        )}
      </div>
    </div>
  )
}
