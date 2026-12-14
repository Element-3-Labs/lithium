import type { ApiClient, Schemas } from '@lithium/api-client'
import { audioLine, qualities, subtitleLine, unwrap } from '@lithium/core'
import { Play } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Themed } from '@/lib/artwork'
import { colors, px, space, type } from '@/theme'
import { Button, Dialog, ErrorText, Select } from './ui'

/** Subtitles drawn as pictures: the server draws them into the video (as `is_image_subtitle` on the server). */
const IMAGE_SUBTITLES = ['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub']

/** The player's start choices, as its address params ('off': no subtitles). */
export type PlayChoices = { audio?: string; subtitle: string; subimage?: string; quality?: string }

/** "Play with…" (web components/PlayWithDialog.tsx): the audio track, the subtitles and the quality, chosen before a file plays. */
export function PlayWithDialog({ api, file, title, onPlay, onClose }: { api: ApiClient; file: number | null; title: string; onPlay: (choices: PlayChoices) => void; onClose: () => void }) {
  const [info, setInfo] = useState<Schemas['MediaInfo'] | null>(null)
  const [error, setError] = useState('')
  const [audio, setAudio] = useState('')
  const [subtitle, setSubtitle] = useState('off')
  const [quality, setQuality] = useState('original')

  useEffect(() => {
    if (file == null) return
    let live = true
    setInfo(null)
    setError('')
    setSubtitle('off')
    setQuality('original')
    unwrap(api.GET('/api/v1/files/{id}/info', { params: { path: { id: file } } })).then(
      (found) => {
        if (!live) return
        setInfo(found)
        setAudio(String((found.audio.find((a) => a.default) ?? found.audio[0])?.index ?? ''))
      },
      (e: Error) => live && setError(e.message),
    )
    return () => {
      live = false
    }
  }, [api, file])

  function play() {
    const image = IMAGE_SUBTITLES.includes(info?.subtitles.find((s) => String(s.index) === subtitle)?.codec ?? '')
    onPlay({ audio: audio || undefined, subtitle, subimage: image ? '1' : undefined, quality: quality === 'original' ? undefined : quality })
  }

  const choice = (label: string, value: string, onChange: (value: string) => void, options: { value: string; label: string }[]) => (
    <View style={{ gap: space[2] }}>
      <Text style={[type.bodySm, { fontWeight: '500', color: colors.foreground }]}>{label}</Text>
      <Select label={label} value={value} onChange={onChange} options={options} minWidth={px(448)} />
    </View>
  )
  return (
    <Dialog open={file != null} onClose={onClose} title="Play with…" description={title}>
      {error ? (
        <ErrorText>Couldn’t read the file’s tracks: {error}</ErrorText>
      ) : !info ? (
        <Text style={[type.bodySm, { color: colors.muted }]}>Reading the file’s tracks…</Text>
      ) : (
        <View style={{ gap: space[5] }}>
          {info.audio.length > 0 && choice('Audio', audio, setAudio, info.audio.map((a) => ({ value: String(a.index), label: audioLine(a) })))}
          {choice('Subtitles', subtitle, setSubtitle, [{ value: 'off', label: 'Off' }, ...info.subtitles.map((s) => ({ value: String(s.index), label: subtitleLine(s) }))])}
          {choice('Quality', quality, setQuality, qualities.map((q) => ({ value: q.value == null ? 'original' : String(q.value), label: q.label })))}
        </View>
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Button large primary disabled={!info} label="Play" icon={<Themed>{(theme) => <Play size={px(16)} color={theme.accentForeground} fill={theme.accentForeground} />}</Themed>} onPress={play} />
      </View>
    </Dialog>
  )
}
