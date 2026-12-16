import type { Schemas } from '@lithium/api-client'
import { languageName, unwrap } from '@lithium/core'
import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { Skeleton } from '@/components/Skeleton'
import { Button, Dialog, ErrorText, Select } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { useSession } from '@/lib/session'
import { foundDetails, searchLanguage, SUBTITLE_LANGUAGES } from '@/lib/subtitles'
import { colors, px, radius, space, type } from '@/theme'

type Found = Schemas['Found']

/**
 * Finds subtitles for a file on OpenSubtitles and downloads one to the server (web
 * components/SubtitleSearch.tsx); `onAdded` gets its language once it's there.
 */
export function SubtitleSearch({ fileId, open, onClose, onAdded }: { fileId: number; open: boolean; onClose: () => void; onAdded: (language: string) => void }) {
  const { api, user } = useSession()
  const theme = useTheme()
  const [language, setLanguage] = useState('eng')
  const [results, setResults] = useState<Found[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  /** The latest search: an older one answering late (the language was changed meanwhile) is dropped. */
  const latest = useRef(0)

  async function search(lang: string) {
    const n = ++latest.current
    setResults(null)
    setError('')
    try {
      const found = await unwrap(api.GET('/api/v1/files/{id}/subtitles/search', { params: { path: { id: fileId }, query: { language: lang } } }))
      if (n === latest.current) setResults(found)
    } catch (e) {
      if (n === latest.current) setError((e as Error).message)
    }
  }

  useEffect(() => {
    if (!open) return
    const lang = searchLanguage(user)
    setLanguage(lang)
    void search(lang)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [open])

  async function use(found: Found) {
    setBusy(true)
    try {
      await unwrap(
        api.POST('/api/v1/files/{id}/subtitles', {
          params: { path: { id: fileId } },
          body: { provider_file_id: found.provider_file_id, language: found.language, release: found.release, forced: found.forced, hearing_impaired: found.hearing_impaired },
        }),
      )
      onClose()
      onAdded(found.language)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Find subtitles" description="From OpenSubtitles. They're kept on the server, and your media folders aren't changed." width={px(672)}>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <Select
            label="Language"
            value={language}
            options={SUBTITLE_LANGUAGES}
            minWidth={px(240)}
            onChange={(v) => {
              setLanguage(v)
              void search(v)
            }}
          />
        </View>
        <Button label="Search again" height={px(44)} onPress={() => void search(language)} />
      </View>
      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : !results ? (
        <View accessibilityState={{ busy: true }} style={{ gap: space[2] }}>
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} style={{ height: px(56), borderRadius: radius.md }} />
          ))}
        </View>
      ) : !results.length ? (
        <Text style={[type.body, { color: colors.muted }]}>None found in {languageName(language) ?? language}.</Text>
      ) : (
        <View style={{ gap: space[1] }}>
          {results.slice(0, 30).map((r, i) => (
            <View key={r.provider_file_id} style={{ flexDirection: 'row', alignItems: 'center', gap: space[4], borderRadius: radius.md, paddingHorizontal: space[3], paddingVertical: space[2], backgroundColor: i % 2 === 0 ? theme.background : undefined }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.bodySm, { color: colors.foreground }]}>{r.release || 'Untitled'}</Text>
                <Text style={[type.label, { fontWeight: '400', color: colors.muted }]}>
                  {r.exact && <Text style={{ color: colors.success }}>Made for this file · </Text>}
                  {foundDetails(r)}
                </Text>
              </View>
              <Button small primary={r.exact} label="Use" accessibilityLabel={`Use ${r.release || 'Untitled'}`} disabled={busy} onPress={() => void use(r)} />
            </View>
          ))}
        </View>
      )}
    </Dialog>
  )
}
