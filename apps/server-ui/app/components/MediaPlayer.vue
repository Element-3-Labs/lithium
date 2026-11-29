<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import type Hls from 'hls.js'
import { AudioLines, Captions, Gauge, Maximize, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX, X } from '@lucide/vue'

/**
 * Plays a library file, or a download while it downloads: the server decides per this browser
 * (direct play, direct stream or transcode), the player follows with native playback or HLS, and
 * offers audio, subtitle and quality choices. Progress is only kept for library items.
 */
const props = defineProps<{ item?: Schemas['ItemDetail']; fileId?: number; download?: { id: number; title: string; file?: number } }>()
const emit = defineEmits<{ close: []; progress: [item: Schemas['Item']] }>()
const api = useApi()
const { user } = useSession()
const advanced = useAdvanced()

const root = ref<HTMLElement | null>(null)
const media = ref<HTMLVideoElement | HTMLAudioElement | null>(null)
const session = ref<Schemas['PlaybackSession'] | null>(null)
const error = ref('')
const loading = ref(true)
const paused = ref(true)
const muted = ref(false)
/** Position in the file (seconds), whatever the session's start. */
const position = ref(0)
const scrubbing = ref<number | null>(null)
const controlsVisible = ref(true)
const audioStream = ref<number | null>(null)
const subtitle = ref<number | null>(null)
const quality = ref<number | null>(null)
const audioOnly = computed(() => props.item?.kind === 'track')
const title = computed(() => props.item?.title ?? props.download?.title ?? '')
/** Subtitle search works on library files. */
const canFind = computed(() => props.fileId != null && !props.download)
const finding = ref(false)

/** A subtitle was downloaded: restart where we are and show it. */
async function subtitleAdded(language: string) {
  await open(position.value)
  const added = session.value?.subtitle_tracks.filter((t) => t.external && sameLanguage(t.language, language)).at(-1)
  if (added) chooseSubtitle(added.index)
}
const duration = computed(() => session.value?.duration ?? 0)
const offset = computed(() => (session.value?.method === 'direct' ? 0 : (session.value?.start ?? 0)))
const textSubtitle = computed(() => session.value?.subtitle_tracks.find((t) => t.index === subtitle.value && !t.image) ?? null)
const qualities = [
  { label: 'Original', value: null },
  { label: '20 Mb/s', value: 20_000_000 },
  { label: '8 Mb/s', value: 8_000_000 },
  { label: '4 Mb/s', value: 4_000_000 },
  { label: '2 Mb/s', value: 2_000_000 },
]
const methodLabel = computed(() => ({ direct: 'Direct play', remux: 'Direct stream', transcode: 'Converting' })[session.value?.method ?? 'direct'])

let hls: Hls | null = null
let lastReport = 0
let hideTimer: ReturnType<typeof setTimeout> | undefined
let capabilities: ReturnType<typeof browserCapabilities> | null = null
/** Last session told to stop, so closing and unmounting stop it only once. */
let stopped: string | null = null

function trackLabel(track: { language?: string | null; title?: string | null }, fallback: string) {
  return [languageName(track.language), track.title].filter(Boolean).join(' · ') || fallback
}

/** Starts (or restarts) playback at `at` seconds with the current choices. */
async function open(at: number) {
  loading.value = true
  error.value = ''
  const previous = session.value
  teardown()
  try {
    capabilities ??= browserCapabilities()
    const image = previous?.subtitle_tracks.find((t) => t.index === subtitle.value)?.image
    const body = { capabilities, start: at, audio_stream: audioStream.value, subtitle_stream: image ? subtitle.value : null, max_bitrate: quality.value }
    session.value = await unwrap(
      props.download
        ? api.POST('/api/v1/downloads/{id}/playback', { params: { path: { id: props.download.id } }, body: { ...body, file: props.download.file } })
        : api.POST('/api/v1/files/{id}/playback', { params: { path: { id: props.fileId ?? 0 } }, body }),
    )
  } catch (e) {
    error.value = (e as Error).message
    loading.value = false
    return
  }
  const current = session.value
  audioStream.value = current.audio_stream ?? null
  if (!previous) {
    // First open: follow the user's subtitle preference (forced subtitles by default).
    const language = current.audio_tracks.find((t) => t.index === current.audio_stream)?.language
    subtitle.value = initialSubtitle(current.subtitle_tracks, language, user.value ?? { subtitle_mode: 'forced' })
  }
  position.value = at
  await nextTick()
  const element = media.value
  if (!element) return
  if (current.method === 'direct') {
    element.src = current.url
    element.addEventListener('loadedmetadata', () => (element.currentTime = at), { once: true })
  } else if (preferNativeHls(element)) {
    element.src = current.url
  } else {
    const { default: HlsPlayer } = await import('hls.js')
    hls = new HlsPlayer({ startPosition: 0, maxBufferLength: 30 })
    hls.on(HlsPlayer.Events.ERROR, (_event, data) => {
      if (data.fatal) error.value = 'Playback stopped: the stream couldn’t be read.'
    })
    hls.loadSource(current.url)
    hls.attachMedia(element as HTMLMediaElement)
  }
  element.play().catch(() => {})
}

/**
 * Native HLS only on Safari and devices without Media Source Extensions: Chrome's recent built-in
 * HLS player can't parse FLAC in fMP4, while hls.js handles FLAC, HEVC and HDR through MSE.
 */
function preferNativeHls(element: HTMLMediaElement) {
  const native = element.canPlayType('application/vnd.apple.mpegurl') !== ''
  const safari = navigator.vendor.includes('Apple')
  return native && (safari || !('MediaSource' in window || 'ManagedMediaSource' in window))
}

/** The media element failed (bad stream, unsupported data): say so instead of sitting still. */
function onMediaError() {
  const element = media.value
  if (!element?.error || !session.value) return
  loading.value = false
  error.value = session.value.method === 'direct'
    ? 'This browser couldn’t read the file.'
    : 'The converted stream couldn’t be read by this browser.'
}

function teardown() {
  hls?.destroy()
  hls = null
  const id = session.value?.session_id
  if (id && id !== stopped) {
    stopped = id
    void fetch(`/api/v1/playback/${id}`, { method: 'DELETE', keepalive: true })
  }
}

/** Seeks inside what is ready, else restarts the conversion at that point. */
function seek(target: number) {
  const element = media.value
  const current = session.value
  if (!element || !current) return
  target = Math.max(0, Math.min(duration.value || target, target))
  const local = target - offset.value
  const ready = element.seekable.length ? element.seekable.end(element.seekable.length - 1) : 0
  if (current.method === 'direct' || (local >= 0 && local <= ready)) {
    element.currentTime = local
    position.value = target
  } else {
    void open(target)
  }
  reveal()
}

async function report(force = false) {
  if (!props.item || !duration.value || (!force && Date.now() - lastReport < 10_000)) return
  lastReport = Date.now()
  const body = { position: position.value, duration: duration.value }
  const item = await unwrap(api.PUT('/api/v1/items/{id}/progress', { params: { path: { id: props.item.id } }, body, keepalive: true }))
  emit('progress', item)
}

function onTime() {
  if (media.value) position.value = offset.value + media.value.currentTime
  void report()
}
function onPlaying() {
  loading.value = false
  paused.value = false
  reveal()
}
function toggle() {
  const element = media.value
  if (!element) return
  if (element.paused) element.play().catch(() => {})
  else element.pause()
}
function toggleMute() {
  if (media.value) media.value.muted = muted.value = !muted.value
}
function fullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen()
  else root.value?.requestFullscreen().catch(() => {})
}
function chooseAudio(index: number) {
  if (index === audioStream.value) return
  audioStream.value = index
  void open(position.value)
}
function chooseSubtitle(index: number | null) {
  const wasImage = session.value?.subtitle_tracks.find((t) => t.index === subtitle.value)?.image
  subtitle.value = index
  const isImage = session.value?.subtitle_tracks.find((t) => t.index === index)?.image
  // Image subtitles are drawn into the picture by the server; switching to or from them restarts.
  if (wasImage || isImage) void open(position.value)
}
function chooseQuality(value: number | null) {
  if (value === quality.value) return
  quality.value = value
  void open(position.value)
}

/** Shows the controls; while playing they hide again after 3 s without input. */
function reveal() {
  controlsVisible.value = true
  clearTimeout(hideTimer)
  if (!paused.value && !audioOnly.value) hideTimer = setTimeout(() => (controlsVisible.value = false), 3000)
}
function close() {
  void report(true)
  teardown()
  if (document.fullscreenElement) void document.exitFullscreen()
  emit('close')
}
function onKey(event: KeyboardEvent) {
  reveal()
  if (event.key === 'Escape' && !document.querySelector('[role="menu"]')) {
    event.preventDefault()
    close()
  } else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault()
    toggle()
  }
}

onMounted(async () => {
  await open(props.item && props.item.position > 0 && !props.item.watched ? props.item.position : 0)
  root.value?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
})
onBeforeUnmount(() => {
  clearTimeout(hideTimer)
  void report(true)
  teardown()
})
</script>

<template>
  <div
    ref="root"
    class="fixed inset-0 z-50 flex flex-col bg-black"
    :class="{ 'cursor-none': !controlsVisible }"
    role="dialog"
    aria-modal="true"
    :aria-label="`Playing ${title}`"
    @keydown.capture="onKey"
    @pointermove="reveal"
  >
    <div class="absolute inset-x-0 top-0 z-10 flex items-start gap-4 bg-gradient-to-b from-black/95 via-black/70 to-transparent px-8 pt-6 pb-20 transition-opacity duration-200" :class="controlsVisible ? 'opacity-100' : 'opacity-0'">
      <div class="min-w-0 flex-1">
        <p class="truncate text-xl font-medium">{{ title }}</p>
        <p v-if="advanced && session" class="mt-1 text-sm text-white/70">{{ methodLabel }} · {{ session.reasons.join(' ') }}</p>
      </div>
      <Button variant="ghost" size="icon" aria-label="Close player" @click="close"><X /></Button>
    </div>

    <div class="relative grid flex-1 place-items-center">
      <div v-if="error" class="flex max-w-md flex-col items-center gap-6 px-6 text-center" role="alert">
        <div>
          <p class="text-lg font-medium">This can’t play right now.</p>
          <p class="mt-2 text-white/70">{{ error }}</p>
        </div>
        <div class="flex gap-3">
          <Button data-autofocus @click="open(position)">Try again</Button>
          <Button variant="secondary" @click="close">Back</Button>
        </div>
      </div>
      <component
        :is="audioOnly ? 'audio' : 'video'"
        v-show="!error"
        ref="media"
        playsinline
        crossorigin="anonymous"
        class="max-h-full w-full"
        @click="toggle"
        @timeupdate="onTime"
        @playing="onPlaying"
        @waiting="loading = true"
        @play="paused = false"
        @pause="paused = true; reveal(); report(true)"
        @ended="report(true)"
        @error="onMediaError"
      >
        <track v-if="textSubtitle?.url" :key="`${session?.session_id}-${textSubtitle.index}`" kind="subtitles" :src="textSubtitle.url" :srclang="textSubtitle.language ?? undefined" label="Subtitles" default />
      </component>
      <div v-if="loading && !error" class="pointer-events-none absolute grid place-items-center" aria-live="polite">
        <span class="size-10 animate-spin rounded-full border-4 border-white/20 border-t-white" />
        <span class="sr-only">Loading</span>
      </div>
    </div>

    <div
      v-if="!error"
      class="absolute inset-x-0 bottom-0 flex flex-col gap-4 bg-gradient-to-t from-black/90 to-transparent px-8 pt-16 pb-8 transition-opacity duration-200"
      :class="controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'"
    >
      <div class="flex items-center gap-4 text-sm tabular-nums">
        <span class="w-16">{{ formatDuration(scrubbing ?? position) }}</span>
        <input
          type="range"
          min="0"
          :max="duration || 0"
          step="1"
          :value="scrubbing ?? position"
          class="h-2 flex-1 cursor-pointer accent-[var(--primary)]"
          aria-label="Position"
          :aria-valuetext="`${formatDuration(position)} of ${formatDuration(duration)}`"
          @input="scrubbing = Number(($event.target as HTMLInputElement).value)"
          @change="seek(Number(($event.target as HTMLInputElement).value)); scrubbing = null"
        />
        <span class="w-16 text-right">{{ formatDuration(duration) }}</span>
      </div>
      <div class="flex items-center gap-2">
        <Button variant="ghost" size="icon-lg" aria-label="Back 10 seconds" @click="seek(position - 10)"><RotateCcw /></Button>
        <Button size="icon-lg" class="size-14 rounded-full" :aria-label="paused ? 'Play' : 'Pause'" data-autofocus @click="toggle">
          <Play v-if="paused" class="size-6 fill-current" /><Pause v-else class="size-6 fill-current" />
        </Button>
        <Button variant="ghost" size="icon-lg" aria-label="Forward 10 seconds" @click="seek(position + 10)"><RotateCw /></Button>
        <span class="flex-1" />

        <DropdownMenu v-if="session && session.audio_tracks.length > 1">
          <DropdownMenuTrigger as-child><Button variant="ghost" size="icon-lg" aria-label="Audio track"><AudioLines /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" class="w-72">
            <DropdownMenuLabel>Audio</DropdownMenuLabel>
            <DropdownMenuRadioGroup :model-value="String(audioStream)">
              <DropdownMenuRadioItem v-for="track in session.audio_tracks" :key="track.index" :value="String(track.index)" @select="chooseAudio(track.index)">
                <span class="flex flex-col"><span>{{ trackLabel(track, track.name) }}</span><span class="text-xs text-muted-foreground">{{ track.name }}</span></span>
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu v-if="session && (session.subtitle_tracks.length || canFind)">
          <DropdownMenuTrigger as-child><Button variant="ghost" size="icon-lg" aria-label="Subtitles"><Captions /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" class="w-72">
            <DropdownMenuLabel>Subtitles</DropdownMenuLabel>
            <DropdownMenuRadioGroup :model-value="String(subtitle)">
              <DropdownMenuRadioItem value="null" @select="chooseSubtitle(null)">Off</DropdownMenuRadioItem>
              <DropdownMenuRadioItem v-for="track in session.subtitle_tracks" :key="track.index" :value="String(track.index)" @select="chooseSubtitle(track.index)">
                {{ track.external ? (languageName(track.language) ?? track.title) : trackLabel(track, `Track ${track.index}`) }}<span v-if="track.forced" class="text-xs text-muted-foreground">&nbsp;· forced</span>
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <template v-if="canFind">
              <DropdownMenuSeparator />
              <DropdownMenuItem @select="finding = true">Find subtitles…</DropdownMenuItem>
            </template>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu v-if="!audioOnly">
          <DropdownMenuTrigger as-child><Button variant="ghost" size="icon-lg" aria-label="Quality"><Gauge /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" class="w-48">
            <DropdownMenuLabel>Quality</DropdownMenuLabel>
            <DropdownMenuRadioGroup :model-value="String(quality)">
              <DropdownMenuRadioItem v-for="q in qualities" :key="q.label" :value="String(q.value)" @select="chooseQuality(q.value)">{{ q.label }}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button variant="ghost" size="icon-lg" :aria-label="muted ? 'Unmute' : 'Mute'" @click="toggleMute"><VolumeX v-if="muted" /><Volume2 v-else /></Button>
        <Button v-if="!audioOnly" variant="ghost" size="icon-lg" aria-label="Full screen" @click="fullscreen"><Maximize /></Button>
      </div>
    </div>
    <SubtitleSearch v-if="canFind && fileId != null" v-model:open="finding" :file-id="fileId" @added="subtitleAdded" />
  </div>
</template>

<style scoped>
video::cue {
  font-size: 1.35em;
  line-height: 1.35;
  background: rgb(0 0 0 / 0.65);
  color: #fff;
}
</style>
