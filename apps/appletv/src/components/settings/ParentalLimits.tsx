import { DAY_NAMES, type LimitsDraft, newWindow, type ViewingWindow } from '@lithium/core'
import { Plus, X } from 'lucide-react-native'
import { View } from 'react-native'
import { Labelled, Muted, SwitchRow } from '@/components/settings/Settings'
import { Button, Field, Select } from '@/components/ui'
import { useTheme } from '@/lib/artwork'
import { colors, px, radius, space } from '@/theme'

/** Every half hour: a time picked with the remote, not typed. */
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
const times = (current: string) => [...new Set([...HALF_HOURS, current])].sort().map((t) => ({ value: t, label: t }))

/** web components/ParentalLimits.tsx: tags to hide or to keep only, and viewing hours. */
export default function ParentalLimits({ value, onChange }: { value: LimitsDraft; onChange: (value: LimitsDraft) => void }) {
  const theme = useTheme()
  const set = (patch: Partial<LimitsDraft>) => onChange({ ...value, ...patch })
  const hours = value.hours ?? []
  const setWindow = (i: number, w: ViewingWindow) => set({ hours: hours.map((x, j) => (j === i ? w : x)) })
  return (
    <>
      <View style={{ gap: space[2], alignItems: 'flex-start' }}>
        <Field label="Hide titles tagged" value={value.blocked} placeholder="horror, gore" onChangeText={(blocked) => set({ blocked })} autoCapitalize="none" />
        <Muted>Commas between tags. A show’s tags hide its episodes too.</Muted>
      </View>
      <View style={{ gap: space[2], alignItems: 'flex-start' }}>
        <Field label="Only show titles tagged" value={value.allowed} placeholder="Empty: every title" onChangeText={(allowed) => set({ allowed })} autoCapitalize="none" />
        <Muted>Movies and shows without one of these stay hidden. Music isn’t affected.</Muted>
      </View>
      <View style={{ gap: space[3] }}>
        <View style={{ maxWidth: px(448) }}>
          <SwitchRow small title="Only at set hours" on={value.hours !== null} onChange={(on) => set({ hours: on ? [newWindow()] : null })} />
        </View>
        {hours.map((w, i) => (
          <View key={i} style={{ gap: space[3], borderRadius: radius.lg, backgroundColor: theme.background, paddingHorizontal: space[5], paddingVertical: space[4] }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }} accessibilityLabel={`Days of period ${i + 1}`}>
              {DAY_NAMES.map((name, d) => {
                const day = d + 1
                const on = w.days.includes(day)
                return <Button key={name} small label={name} pressed={on} onPress={() => setWindow(i, { ...w, days: on ? w.days.filter((x) => x !== day) : [...w.days, day].sort() })} />
              })}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: space[4] }}>
              <Labelled label="From">
                <Select label="From" value={w.from} options={times(w.from)} onChange={(from) => setWindow(i, { ...w, from })} minWidth={px(128)} />
              </Labelled>
              <Labelled label="To" hint="00:00 is midnight.">
                <Select label="To" value={w.to} options={times(w.to)} onChange={(to) => setWindow(i, { ...w, to })} minWidth={px(128)} />
              </Labelled>
              <Button ghost small accessibilityLabel={`Remove period ${i + 1}`} icon={<X size={px(16)} color={colors.foreground} />} onPress={() => set({ hours: hours.filter((_, j) => j !== i) })} />
            </View>
          </View>
        ))}
        {value.hours !== null && (
          <View style={{ gap: space[2], alignItems: 'flex-start' }}>
            <Button ghost small label="Add a period" icon={<Plus size={px(16)} color={colors.foreground} />} onPress={() => set({ hours: [...hours, newWindow()] })} />
            <Muted>{hours.length ? 'Outside these hours (the server’s time) nothing plays. An end before the start runs past midnight.' : 'With no period, nothing plays at all.'}</Muted>
          </View>
        )}
      </View>
    </>
  )
}
