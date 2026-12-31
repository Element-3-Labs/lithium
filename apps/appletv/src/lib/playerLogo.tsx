import type { Schemas } from '@lithium/api-client'
import { LITHIUM_MARK, markSize, unwrap } from '@lithium/core'
import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { StyleSheet } from 'react-native'
import { AuthImage } from '@/components/AuthImage'
import { useSession } from '@/lib/session'

/** Each server's own logo, as it was last seen: shown at once the next time. */
const logos = new Map<string, Schemas['PlayerLogo'] | null>()
/** The logo the server has for music without a cover; null: Lithium's. Undefined until known. */
export function useLogo() {
  const { api, key } = useSession()
  const id = key ?? ''
  const [, redraw] = useState(0)
  useEffect(() => {
    let live = true
    unwrap(api.GET('/api/v1/player/logo'))
      // An older server, or one that can't be reached: what it had, else Lithium's.
      .then((logo) => logo ?? null, () => logos.get(id) ?? null)
      .then((logo) => (logos.set(id, logo), live && redraw((n) => n + 1)))
    return () => void (live = false)
  }, [api, id])
  return logos.get(id)
}

/** The Lithium mark, or the server's own logo (web useMark), how much of a square it takes, and its colours if it's the server's. */
export function useMark() {
  const logo = useLogo()
  const [broken, setBroken] = useState<string>()
  const own = logo && logo.url !== broken ? logo : null
  const picture = (width: number) =>
    own ? (
      <AuthImage path={own.url} width={width} onFail={() => setBroken(own.url)} style={StyleSheet.absoluteFill} />
    ) : (
      logo !== undefined && <Image source={require('../../assets/images/no-cover-mark.webp')} style={StyleSheet.absoluteFill} contentFit="fill" />
    )
  return { ...markSize(own ?? LITHIUM_MARK), picture, colors: own?.colors }
}
