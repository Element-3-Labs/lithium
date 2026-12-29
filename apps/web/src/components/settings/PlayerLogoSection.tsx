import type { Schemas } from '@lithium/api-client'
import { LITHIUM_MARK, markSize, smokeColors, unwrap } from '@lithium/core'
import { Disc3, ImageUp, LoaderCircle, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import mark from '@/assets/no-cover/mark.webp'
import SettingsSection from '@/components/settings/SettingsSection'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/connection'
import { ServerImg } from '@/lib/image'

/** The logo that bounces in the full-screen player when music has no cover: Lithium's, or the server's own. */
export default function PlayerLogoSection() {
  const [logo, setLogo] = useState<Schemas['PlayerLogo'] | null>()
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    unwrap(api().GET('/api/v1/player/logo')).then((had) => setLogo(had ?? null), (e: Error) => setError(e.message))
  }, [])

  async function run(what: 'upload' | 'remove', action: () => Promise<Schemas['PlayerLogo'] | null>, done: string) {
    setBusy(what)
    setError('')
    try {
      setLogo(await action())
      toast.success(done)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
      if (input.current) input.current.value = ''
    }
  }
  const upload = (file: File) =>
    // The generated type says bytes; the file goes as it is.
    run('upload', async () => (await unwrap(api().PUT('/api/v1/player/logo', { body: file as never, bodySerializer: (body) => body as never, headers: { 'Content-Type': file.type } }))) ?? null, 'Logo saved')
  const remove = () => run('remove', async () => (await unwrap(api().DELETE('/api/v1/player/logo')), null), 'Back to Lithium’s logo')

  const size = markSize(logo ?? LITHIUM_MARK)
  const box = { width: `${size.across * 150}%`, height: `${size.down * 150}%` }
  return (
    <SettingsSection icon={Disc3} title="Player logo" status={logo === undefined ? 'Loading…' : logo ? 'Your own logo' : 'Lithium’s logo'}>
      <p className="text-sm text-muted-foreground">
        In the full-screen player, a logo bounces in place of a missing cover, like on an old DVD player (or for every song, if “DVD-like logo” is chosen there). Use your own instead of Lithium’s: a PNG or WebP with a transparent background looks best. The player takes its colours. Everyone on this server sees it.
      </p>
      <div className="flex flex-wrap items-center gap-5">
        <div className="grid size-28 flex-none place-items-center overflow-hidden rounded-xl" style={{ background: smokeColors(logo?.colors).ground }} data-player-logo={logo ? 'own' : 'lithium'}>
          {logo ? <ServerImg src={logo.url} alt="Your logo" style={box} /> : logo === null && <img src={mark} alt="Lithium’s logo" style={box} />}
        </div>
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
              if (file) void upload(file)
            }}
          />
          <Button type="button" variant="secondary" disabled={!!busy || logo === undefined} onClick={() => input.current?.click()}>
            {busy === 'upload' ? <LoaderCircle className="animate-spin" /> : <ImageUp />} {logo ? 'Change logo' : 'Use your own logo'}
          </Button>
          {logo && (
            <Button type="button" variant="ghost" disabled={!!busy} onClick={() => void remove()}>
              {busy === 'remove' ? <LoaderCircle className="animate-spin" /> : <RotateCcw />} Use Lithium’s
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </SettingsSection>
  )
}
