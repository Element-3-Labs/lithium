import type { Schemas } from '@lithium/api-client'
import { unwrap } from '@lithium/core'
import { Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ItemContextMenu, type MenuAction } from '@/components/ItemMenu'
import { useFeatureEvents } from '@/hooks/useFeatureEvents'
import Row from '@/components/Row'
import Mosaic from '@/components/radio/Mosaic'
import { startRadio } from '@/lib/queue'
import { api } from '@/lib/servers'

type Suggested = Schemas['SuggestedRadio']
type Feature = (item: Schemas['Item'] | null, server: string) => void

/** One ready-made radio: its covers and name; selecting it plays it, admins save it from its menu. */
function SuggestedTile({ radio, server, onSave, onFeature }: { radio: Suggested; server: string; onSave?: () => void; onFeature?: Feature }) {
  // shortcut: a stand-in item carrying its colours (all the page's tint reads); featuring took items only.
  const featureEvents = useFeatureEvents(onFeature && ((on) => onFeature(on ? ({ id: 0, kind: 'mix', title: radio.title, colors: radio.colors } as Schemas['Item']) : null, server)))
  const actions: MenuAction[] = onSave ? [{ label: 'Save as a radio', icon: Save, onSelect: onSave }] : []
  return (
    <ItemContextMenu actions={actions}>
      <button type="button" data-media data-shape="square" className="group flex w-full flex-col gap-3 rounded-lg text-left outline-none" aria-label={`Play ${radio.title}`} onClick={() => startRadio(server, { suggested: radio.key }, radio.title)} {...featureEvents}>
        <span className="relative grid aspect-square place-items-center overflow-hidden rounded-lg bg-surface-raised shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] transition-transform duration-200 group-hover:scale-[1.03] group-focus-visible:scale-[1.05] group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-[var(--ring)] group-focus-visible:outline-solid">
          <Mosaic server={server} albums={radio.cover_ids} />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{radio.title}</span>
          <span className="block h-5 truncate text-sm text-muted-foreground">Radio</span>
        </span>
      </button>
    </ItemContextMenu>
  )
}

/** "Made for you": radios the server picks from what the person plays; admins can keep one in the library (`onSaved`). Focused or hovered, one tints the page with its first album's colours (`onFeature`). */
export default function MadeForYou({ server, library, admin, onSaved, onFeature }: { server: string; library: number; admin: boolean; onSaved: () => void; onFeature?: Feature }) {
  const [radios, setRadios] = useState<Suggested[]>([])
  useEffect(() => {
    let live = true
    unwrap(api(server).GET('/api/v1/radio/suggested'))
      .then((found) => live && setRadios(found))
      .catch(() => live && setRadios([]))
    return () => {
      live = false
    }
  }, [server])
  async function save(radio: Suggested) {
    try {
      await unwrap(api(server).POST('/api/v1/libraries/{id}/mixes', { params: { path: { id: library } }, body: { name: radio.title, rules: radio.rules } }))
      toast(`${radio.title} is in the library`)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  if (!radios.length) return null
  return <Row id="made-for-you" title="Made for you" tiles={radios.map((radio) => <SuggestedTile key={radio.key} radio={radio} server={server} onSave={admin ? () => void save(radio) : undefined} onFeature={onFeature} />)} />
}
