import type { Schemas } from '@lithium/api-client'
import { audioLine, qualities, subtitleLine, unwrap } from '@lithium/core'
import { Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api } from '@/lib/servers'

/** Subtitles drawn as pictures: the server draws them into the video (as `is_image_subtitle` on the server). */
const IMAGE_SUBTITLES = ['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub']

export type PlayChoices = { audio: number | null; subtitle: number | null; subtitleImage: boolean; quality: number | null }

/** "Play with…": the audio track, the subtitles and the quality, chosen before a file plays. */
export default function PlayWithDialog({ file, title, onPlay, onClose }: { file: { server: string; id: number } | null; title: string; onPlay: (choices: PlayChoices) => void; onClose: () => void }) {
  const [info, setInfo] = useState<Schemas['MediaInfo'] | null>(null)
  const [error, setError] = useState('')
  const [audio, setAudio] = useState('')
  const [subtitle, setSubtitle] = useState('off')
  const [quality, setQuality] = useState('original')

  useEffect(() => {
    if (!file) return
    let live = true
    setInfo(null)
    setError('')
    setSubtitle('off')
    setQuality('original')
    unwrap(api(file.server).GET('/api/v1/files/{id}/info', { params: { path: { id: file.id } } })).then(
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
  }, [file?.server, file?.id])

  function play() {
    const chosen = subtitle === 'off' ? null : Number(subtitle)
    onPlay({
      audio: audio ? Number(audio) : null,
      subtitle: chosen,
      subtitleImage: IMAGE_SUBTITLES.includes(info?.subtitles.find((s) => s.index === chosen)?.codec ?? ''),
      quality: quality === 'original' ? null : Number(quality),
    })
  }

  return (
    <Dialog open={!!file} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="p-8 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl">Play with…</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">Couldn’t read the file’s tracks: {error}</p>
        ) : !info ? (
          <p className="text-sm text-muted-foreground">Reading the file’s tracks…</p>
        ) : (
          <div className="flex flex-col gap-5">
            {info.audio.length > 0 && (
              <Choice id="play-with-audio" label="Audio" value={audio} onChange={setAudio} arrival options={info.audio.map((a) => [String(a.index), audioLine(a)])} />
            )}
            <Choice id="play-with-subtitles" label="Subtitles" value={subtitle} onChange={setSubtitle} arrival={!info.audio.length} options={[['off', 'Off'], ...info.subtitles.map((s): [string, string] => [String(s.index), subtitleLine(s)])]} />
            <Choice id="play-with-quality" label="Quality" value={quality} onChange={setQuality} options={qualities.map((q): [string, string] => [q.value == null ? 'original' : String(q.value), q.label])} />
          </div>
        )}
        <DialogFooter>
          <Button size="lg" onClick={play} disabled={!info}>
            <Play className="fill-current" /> Play
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Choice({ id, label, value, onChange, options, arrival }: { id: string; label: string; value: string; onChange: (value: string) => void; options: [string, string][]; arrival?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full" data-arrival={arrival || undefined}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(([v, text]) => (
            <SelectItem key={v} value={v}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
