<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'

/** One plain sentence about how a library is doing. */
const props = defineProps<{ library: Schemas['Library'] }>()
const { progress } = useLibraries()
const counts = computed(() => progress.value[props.library.id])
/** Files left to move while the library is being organized, from the server's events. */
const organizing = useState<Record<number, number>>('organizing', () => ({}))
useEvents((event) => {
  const id = event.data?.library_id as number | undefined
  if (id !== props.library.id) return
  if (event.type === 'organize.progress') organizing.value = { ...organizing.value, [id]: event.data.remaining as number }
  if (event.type === 'organize.finished') {
    const { [id]: _, ...rest } = organizing.value
    organizing.value = rest
  }
})
const percent = computed(() => (counts.value && counts.value.found ? (counts.value.processed / counts.value.found) * 100 : null))

const status = computed(() => {
  const { library } = props
  if (library.scanning) {
    const c = counts.value
    if (!c) return { tone: 'text-info', text: 'Looking through your folders…' }
    if (c.processed >= c.found) return { tone: 'text-info', text: `Found ${plural(c.found, 'file')} · finishing up…` }
    return { tone: 'text-info', text: `Found ${plural(c.found, 'file')} · added ${c.processed.toLocaleString('en-US')} so far` }
  }
  const left = organizing.value[library.id]
  if (left !== undefined) return { tone: 'text-info', text: `Organizing · ${plural(left, 'file')} left` }
  if (library.last_scan_error) return { tone: 'text-danger', text: 'A folder can’t be reached. Its items are kept.' }
  if (!library.last_scan_at) return { tone: 'text-info', text: 'Waiting for the first scan…' }
  if (library.stats.artwork_moving > 0)
    return { tone: 'text-info', text: `Moving artwork · ${library.stats.artwork_moving.toLocaleString('en-US')} left` }
  if (library.stats.metadata_refreshing > 0)
    return { tone: 'text-info', text: `Refreshing info · ${library.stats.metadata_refreshing.toLocaleString('en-US')} left` }
  if (library.stats.item_count === 0) return { tone: 'text-muted-foreground', text: 'No media found in its folders yet.' }
  if (library.stats.metadata_pending > 0)
    return {
      tone: 'text-warning',
      text:
        library.kind === 'movies'
          ? `${plural(library.stats.metadata_pending, 'movie')} waiting for posters`
          : `Finding artwork for ${plural(library.stats.metadata_pending, 'item')}`,
    }
  return { tone: 'text-success', text: `Up to date · scanned ${timeAgo(library.last_scan_at)}` }
})
</script>

<template>
  <div class="flex flex-col gap-2">
    <p class="text-sm" :class="status.tone" role="status">{{ status.text }}</p>
    <div v-if="library.scanning" class="h-1.5 overflow-hidden rounded-full bg-surface-raised" aria-hidden="true">
      <div v-if="percent !== null" class="h-full rounded-full bg-info transition-[width] duration-200" :style="{ width: `${percent}%` }" />
      <div v-else class="h-full w-1/3 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-info" />
    </div>
  </div>
</template>

<style>
@keyframes slide { from { transform: translateX(-100%) } to { transform: translateX(300%) } }
</style>
