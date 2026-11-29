<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Maximize, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX, X } from '@lucide/vue'

/**
 * Direct play in the browser with Lithium's own controls (usable with a mouse, keyboard or TV remote):
 * resumes, reports progress, and says plainly when the browser can't play the file.
 */
const props = defineProps<{ item: Schemas['ItemDetail']; fileId: number }>()
const emit = defineEmits<{ close: []; progress: [item: Schemas['Item']] }>()
const api = useApi()
const root = ref<HTMLElement | null>(null)
const media = ref<HTMLVideoElement | HTMLAudioElement | null>(null)
const unsupported = ref(false)
/** Why the browser can't play part of this file, decided from media info before loading. */
const problem = ref<{ part: 'video' | 'audio'; reason: string } | null>(null)
/** Media loads only once the check passed, or the user accepted playing without sound. */
const ready = ref(false)
const paused = ref(true)
const muted = ref(false)
const current = ref(0)
const duration = ref(0)
const controlsVisible = ref(true)
const audioOnly = computed(() => props.item.kind === 'track')
let lastReport = 0
let hideTimer: ReturnType<typeof setTimeout> | undefined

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

/** Shows the controls; while playing they hide again after 3 s without input. */
function reveal() {
  controlsVisible.value = true
  clearTimeout(hideTimer)
  if (!paused.value && !audioOnly.value) hideTimer = setTimeout(() => (controlsVisible.value = false), 3000)
}

function onLoaded() {
  const element = media.value
  if (!element) return
  duration.value = element.duration
  if (props.item.position > 0 && props.item.position < element.duration - 5) element.currentTime = props.item.position
  element.play().catch(() => {})
}
function toggle() {
  const element = media.value
  if (!element) return
  if (element.paused) element.play().catch(() => {})
  else element.pause()
}
function seek(delta: number) {
  if (media.value) media.value.currentTime = Math.max(0, Math.min(duration.value, media.value.currentTime + delta))
  reveal()
}
function scrub(event: Event) {
  if (media.value) media.value.currentTime = Number((event.target as HTMLInputElement).value)
}
function toggleMute() {
  if (media.value) media.value.muted = muted.value = !muted.value
}
function fullscreen() {
  if (document.fullscreenElement) document.exitFullscreen()
  else root.value?.requestFullscreen().catch(() => {})
}
function close() {
  void report(true)
  if (document.fullscreenElement) document.exitFullscreen()
  emit('close')
}
function onKey(event: KeyboardEvent) {
  reveal()
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
  } else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault()
    toggle()
  }
}
onMounted(async () => {
  try {
    const info = await unwrap(api.GET('/api/v1/files/{id}/info', { params: { path: { id: props.fileId } } }))
    const probe = document.createElement(audioOnly.value ? 'audio' : 'video')
    const result = checkPlayback(info, (type) => probe.canPlayType(type))
    if (!result.ok) problem.value = { part: result.part, reason: result.reason }
  } catch {
    // No media info (e.g. ffprobe missing): try playing and rely on the element's error event.
  }
  ready.value = !problem.value
  await nextTick()
  root.value?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
})

function playWithoutSound() {
  problem.value = null
  ready.value = true
  nextTick(() => {
    if (media.value) media.value.muted = muted.value = true
    root.value?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  })
}
onBeforeUnmount(() => {
  clearTimeout(hideTimer)
  void report(true)
})
</script>

<template>
  <div
    ref="root"
    class="fixed inset-0 z-50 flex flex-col bg-black"
    :class="{ 'cursor-none': !controlsVisible }"
    role="dialog"
    aria-modal="true"
    :aria-label="`Playing ${item.title}`"
    @keydown.capture="onKey"
    @pointermove="reveal"
  >
    <div class="absolute inset-x-0 top-0 z-10 flex items-start gap-4 bg-gradient-to-b from-black/95 via-black/70 to-transparent px-8 pt-6 pb-20 transition-opacity duration-200" :class="controlsVisible ? 'opacity-100' : 'opacity-0'">
      <p class="flex-1 truncate text-xl font-medium">{{ item.title }}</p>
      <Button variant="ghost" size="icon" aria-label="Close player" @click="close"><X /></Button>
    </div>

    <div class="grid flex-1 place-items-center">
      <div v-if="problem" class="flex max-w-md flex-col items-center gap-6 px-6 text-center">
        <div>
          <p class="text-lg font-medium">{{ problem.part === 'audio' ? 'This browser can’t play the sound of this file.' : 'This browser can’t play this file.' }}</p>
          <p class="mt-2 text-muted-foreground">It plays as is in the Lithium apps for TV and desktop: {{ problem.reason }}.</p>
        </div>
        <div class="flex gap-3">
          <Button v-if="problem.part === 'audio'" data-autofocus @click="playWithoutSound">Play without sound</Button>
          <Button variant="secondary" :data-autofocus="problem.part === 'video' ? '' : undefined" @click="close">Back</Button>
        </div>
      </div>
      <div v-else-if="unsupported" class="max-w-md px-6 text-center">
        <p class="text-lg font-medium">This browser can’t play this file.</p>
        <p class="mt-2 text-muted-foreground">Its format isn’t supported by web browsers. The Lithium apps for TV and desktop play it.</p>
      </div>
      <component
        :is="audioOnly ? 'audio' : 'video'"
        v-else-if="ready"
        ref="media"
        :src="`/api/v1/files/${fileId}/stream`"
        playsinline
        class="max-h-full w-full"
        @click="toggle"
        @loadedmetadata="onLoaded"
        @timeupdate="current = media?.currentTime ?? 0; report()"
        @play="paused = false; reveal()"
        @pause="paused = true; reveal(); report(true)"
        @ended="report(true)"
        @error="unsupported = true"
      />
    </div>

    <div
      v-if="ready && !unsupported && !problem"
      class="absolute inset-x-0 bottom-0 flex flex-col gap-4 bg-gradient-to-t from-black/85 to-transparent px-8 pt-16 pb-8 transition-opacity duration-200"
      :class="controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'"
    >
      <div class="flex items-center gap-4 text-sm tabular-nums">
        <span class="w-16">{{ formatDuration(current) }}</span>
        <input
          type="range"
          min="0"
          :max="duration || 0"
          step="1"
          :value="current"
          class="h-2 flex-1 cursor-pointer accent-[var(--primary)]"
          aria-label="Position"
          :aria-valuetext="`${formatDuration(current)} of ${formatDuration(duration)}`"
          @input="scrub"
        />
        <span class="w-16 text-right">{{ formatDuration(duration) }}</span>
      </div>
      <div class="flex items-center gap-2">
        <Button variant="ghost" size="icon-lg" aria-label="Back 10 seconds" @click="seek(-10)"><RotateCcw /></Button>
        <Button size="icon-lg" class="size-14 rounded-full" :aria-label="paused ? 'Play' : 'Pause'" data-autofocus @click="toggle">
          <Play v-if="paused" class="size-6 fill-current" /><Pause v-else class="size-6 fill-current" />
        </Button>
        <Button variant="ghost" size="icon-lg" aria-label="Forward 10 seconds" @click="seek(10)"><RotateCw /></Button>
        <span class="flex-1" />
        <Button variant="ghost" size="icon-lg" :aria-label="muted ? 'Unmute' : 'Mute'" @click="toggleMute"><VolumeX v-if="muted" /><Volume2 v-else /></Button>
        <Button v-if="!audioOnly" variant="ghost" size="icon-lg" aria-label="Full screen" @click="fullscreen"><Maximize /></Button>
      </div>
    </div>
  </div>
</template>
