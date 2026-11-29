<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'

/** One plain sentence about how a library is doing. */
const props = defineProps<{ library: Schemas['Library'] }>()

const status = computed(() => {
  const { library } = props
  if (library.scanning) return { tone: 'text-info', text: 'Looking through your files…' }
  if (library.last_scan_error) return { tone: 'text-danger', text: 'A folder can’t be reached. Its items are kept.' }
  if (!library.last_scan_at) return { tone: 'text-info', text: 'Waiting for the first scan…' }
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
      <div class="h-full w-1/3 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-info" />
    </div>
  </div>
</template>

<style>
@keyframes slide { from { transform: translateX(-100%) } to { transform: translateX(300%) } }
</style>
