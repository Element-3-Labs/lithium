import type { Schemas } from '@lithium/api-client'
import { LITHIUM_MARK, markSize, unwrap } from '@lithium/core'
import { useEffect, useState } from 'react'
import mark from '@/assets/no-cover/mark.webp'
import { ServerImg } from '@/lib/image'
import { api } from '@/lib/servers'

/** The app's own colours, which music without a cover plays in when the logo is Lithium's (styles.css's initial ones). */
export const OWN_COLORS = { background: '#101114', accent: '#e5a00d', text: '#1a1300' }

type Logo = Schemas['PlayerLogo']

/** Each server's own logo, as it was last seen: shown at once the next time. */
const logos = new Map<string, Logo | null>()
/** The ones being asked for: several covers ask at once. */
const asking = new Map<string, Promise<void>>()

function ask(server: string | undefined) {
  const key = server ?? ''
  const asked =
    asking.get(key) ??
    unwrap(api(server).GET('/api/v1/player/logo'))
      // An older server, or one that can't be reached: what it had, else Lithium's.
      .then((logo) => logo ?? null, () => logos.get(key) ?? null)
      .then((logo) => (logos.set(key, logo), void asking.delete(key)))
  asking.set(key, asked)
  return asked
}

/** The logo `server` has for music without a cover; null: Lithium's. Undefined until known. */
export function useLogo(server: string | undefined): Logo | null | undefined {
  const [, redraw] = useState(0)
  useEffect(() => {
    let live = true
    void ask(server).then(() => live && redraw((n) => n + 1))
    return () => void (live = false)
  }, [server])
  return logos.get(server ?? '')
}

/** The Lithium mark, or the server's own logo: its picture, which fills what it's in, and how much of a square that takes. */
export function useMark(server: string | undefined) {
  const logo = useLogo(server)
  const [broken, setBroken] = useState<string>()
  const own = logo && logo.url !== broken ? logo : null
  const picture = own ? <ServerImg server={server} src={own.url} alt="" draggable={false} onFail={() => setBroken(own.url)} className="relative size-full object-fill" /> : logo !== undefined && <img src={mark} alt="" draggable={false} className="relative size-full object-fill" />
  return { size: markSize(own ?? LITHIUM_MARK), picture, colors: own?.colors }
}
