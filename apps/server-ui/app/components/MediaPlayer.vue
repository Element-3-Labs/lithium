<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { X } from '@lucide/vue'

/** Direct play in the browser: resumes, reports progress, and says plainly when the browser can't play the file. */
const props = defineProps<{ item: Schemas['ItemDetail']; fileId: number }>()
const emit = defineEmits<{ close: []; progress: [item: Schemas['Item']] }>()
const api = useApi()
const media = ref<HTMLVideoElement | HTMLAudioElement | null>(null)
const unsupported = ref(false)
const audioOnly = computed(() => props.item.kind === 'track')
let lastReport = 0

async function report(force = false) {
  const element = media.value
  if (!element || !Number.isFinite(element.duration) || element.duration <= 0) return
  if (!force && Date.now() - lastReport < 10_000) return
  lastReport = Date.now()
  const body = { position: element.currentTime, duration: element.duration }
  // keepalive lets the last report finish when the page is closed mid-playback.
  const item = await unwrap(api.PUT('/api/v1/items/{id}/progress', { params: { path: { id: props.item.id } }, body, keepalive: true }))
  emit('progress', item)
}

function onLoaded() {
  const element = media.value
  if (element && props.item.position > 0 && props.item.position < element.duration - 5) element.currentTime = props.item.position
  element?.play().catch(() => {})
}

function close() {
  void report(true)
  emit('close')
}
onBeforeUnmount(() => void report(true))
</script>

<template>
  <div class="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-modal="true" :aria-label="`Playing ${item.title}`" @keydown.escape.stop="close">
    <div class="flex items-center gap-4 px-6 py-4">
      <p class="flex-1 truncate text-lg font-medium">{{ item.title }}</p>
      <Button variant="ghost" size="icon" aria-label="Close player" autofocus @click="close"><X /></Button>
    </div>
    <div class="grid flex-1 place-items-center px-6 pb-6">
      <div v-if="unsupported" class="max-w-md text-center">
        <p class="text-lg font-medium">This browser can’t play this file.</p>
        <p class="mt-2 text-muted-foreground">Its format (often MKV, HEVC or DTS audio) isn’t supported by web browsers. The Lithium apps for TV and desktop play it.</p>
      </div>
      <audio v-else-if="audioOnly" ref="media" :src="`/api/v1/files/${fileId}/stream`" controls class="w-full max-w-xl" @loadedmetadata="onLoaded" @timeupdate="report()" @pause="report(true)" @ended="report(true)" @error="unsupported = true" />
      <video v-else ref="media" :src="`/api/v1/files/${fileId}/stream`" controls playsinline class="max-h-full w-full" @loadedmetadata="onLoaded" @timeupdate="report()" @pause="report(true)" @ended="report(true)" @error="unsupported = true" />
    </div>
  </div>
</template>
