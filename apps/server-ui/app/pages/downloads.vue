<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Pause, Play, Trash2, TvMinimalPlay } from '@lucide/vue'
import { toast } from 'vue-sonner'

useHead({ title: 'Downloads · Lithium' })
const api = useApi()
const view = ref<Schemas['Downloads'] | null>(null)
const magnet = ref('')
const removing = ref<Schemas['Download'] | null>(null)
const deleteFiles = ref(false)
const removeOpen = computed({ get: () => !!removing.value, set: (v) => !v && (removing.value = null) })
const stateLabel: Record<string, string> = {
  queued: 'Looking for peers',
  downloading: 'Downloading',
  seeding: 'Seeding',
  paused: 'Paused',
  completed: 'Done',
  failed: 'Failed',
}

async function load() {
  view.value = await unwrap(api.GET('/api/v1/downloads'))
}
onMounted(load)
let timer: ReturnType<typeof setTimeout> | undefined
useEvents((event) => {
  if (!event.type.startsWith('download.')) return
  clearTimeout(timer)
  timer = setTimeout(load, 300)
})

async function add() {
  try {
    const added = await unwrap(api.POST('/api/v1/downloads', { body: { link: magnet.value.trim() } }))
    magnet.value = ''
    toast.success('Added. It starts as soon as peers are found.')
    await load()
    placing.value = added
  } catch (e) {
    toast.error((e as Error).message)
  }
}

/** The download whose library is being chosen. */
const placing = ref<Schemas['Download'] | null>(null)
const placingOpen = computed({ get: () => !!placing.value, set: (v) => !v && (placing.value = null) })

async function place(destination: Schemas['Destination'] | null) {
  const download = placing.value
  placing.value = null
  if (!download || !destination) return
  try {
    const updated = await unwrap(api.PUT('/api/v1/downloads/{id}/destination', { params: { path: { id: download.id } }, body: destination }))
    toast.success(updated.completed_at ? `Adding to ${updated.library_name}.` : `It goes to ${updated.library_name} when it finishes.`)
    await load()
  } catch (e) {
    toast.error((e as Error).message)
  }
}

/** "TV Shows · Firefly" for a download that has a destination. */
const destination = (d: Schemas['Download']) => (d.library_name ? `${d.library_name} · ${d.wanted_title}${d.season != null ? ` · season ${d.season}${d.episodes.length ? `, episode ${d.episodes.join(', ')}` : ''}` : ''}` : '')

async function act(download: Schemas['Download'], action: 'pause' | 'resume') {
  const path = { params: { path: { id: download.id } } }
  await unwrap(action === 'pause' ? api.POST('/api/v1/downloads/{id}/pause', path) : api.POST('/api/v1/downloads/{id}/resume', path))
  await load()
}

/** What's playing, and the videos to pick from when a download has several. */
const playing = ref<{ id: number; title: string; file: number } | null>(null)
const choosing = ref<{ download: Schemas['Download']; videos: Schemas['TorrentFile'][] } | null>(null)
const choosingOpen = computed({ get: () => !!choosing.value, set: (v) => !v && (choosing.value = null) })

async function play(download: Schemas['Download']) {
  try {
    const files = await unwrap(api.GET('/api/v1/downloads/{id}/files', { params: { path: { id: download.id } } }))
    const videos = files.filter((f) => f.video)
    if (!videos.length) return toast.error('This download has no video to play.')
    if (videos.length === 1) return start(download, videos[0]!)
    choosing.value = { download, videos: videos.sort((a, b) => a.name.localeCompare(b.name)) }
  } catch (e) {
    toast.error((e as Error).message)
  }
}

function start(download: Schemas['Download'], file: Schemas['TorrentFile']) {
  choosing.value = null
  playing.value = { id: download.id, title: file.name.split('/').pop() ?? download.name, file: file.index }
}

async function retryImport(download: Schemas['Download']) {
  await unwrap(api.POST('/api/v1/downloads/{id}/import', { params: { path: { id: download.id } } }))
  toast.success('Trying again.')
}

async function remove() {
  const download = removing.value
  if (!download) return
  await unwrap(api.DELETE('/api/v1/downloads/{id}', { params: { path: { id: download.id }, query: { delete_files: deleteFiles.value } } }))
  toast.success(deleteFiles.value ? 'Removed, with its files.' : 'Removed. Its files are kept.')
  deleteFiles.value = false
  await load()
}
</script>

<template>
  <div class="flex flex-col gap-10">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-3xl font-semibold tracking-tight">Downloads</h1>
        <p class="mt-2 text-muted-foreground">What the built-in torrent client is fetching and sharing.</p>
      </div>
      <NuxtLink to="/settings/downloads" class="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">Download settings</NuxtLink>
    </header>

    <p v-if="view?.engine_error" class="rounded-lg border border-danger/60 bg-surface px-5 py-4 text-danger" role="alert">{{ view.engine_error }}</p>

    <form class="flex flex-wrap gap-3" @submit.prevent="add">
      <Input v-model="magnet" required aria-label="Magnet link or .torrent URL" placeholder="Paste a magnet link or .torrent URL" spellcheck="false" class="h-11 min-w-0 flex-1" />
      <Button type="submit" class="h-11">Add</Button>
    </form>

    <div v-if="!view" class="flex flex-col gap-3"><Skeleton v-for="n in 2" :key="n" class="h-24 rounded-xl" /></div>
    <p v-else-if="!view.downloads.length" class="text-muted-foreground">Nothing is downloading. Grab a release from a search, or paste a magnet link above.</p>
    <ul v-else class="flex flex-col gap-3">
      <li v-for="d in view.downloads" :key="d.id" class="flex flex-col gap-3 rounded-xl bg-surface px-6 py-5">
        <div class="flex flex-wrap items-start gap-x-4 gap-y-2">
          <div class="min-w-0 flex-1">
            <p class="font-medium break-all">{{ d.release_title ?? d.name }}</p>
            <p class="text-sm" :class="d.state === 'failed' ? 'text-danger' : 'text-muted-foreground'">
              {{ stateLabel[d.state] ?? d.state }}
              <template v-if="d.state === 'failed' && d.error"> · {{ d.error }}</template>
              <template v-if="d.size"> · {{ formatBytes(d.downloaded) }} of {{ formatBytes(d.size) }}</template>
              <template v-if="d.state === 'downloading' && formatSpeed(d.download_speed)"> · {{ formatSpeed(d.download_speed) }} · {{ formatEta(d.eta_seconds) }}</template>
              <template v-if="['seeding', 'completed'].includes(d.state)"> · shared {{ d.ratio.toFixed(2) }}×</template>
            </p>
          </div>
          <Button v-if="d.state !== 'failed' && d.state !== 'queued'" variant="ghost" size="icon" :aria-label="`Play ${d.name}`" @click="play(d)"><TvMinimalPlay /></Button>
          <Button v-if="['downloading', 'seeding', 'queued'].includes(d.state)" variant="ghost" size="icon" :aria-label="`Pause ${d.name}`" @click="act(d, 'pause')"><Pause /></Button>
          <Button v-else-if="['paused', 'completed'].includes(d.state)" variant="ghost" size="icon" :aria-label="`Resume ${d.name}`" @click="act(d, 'resume')"><Play /></Button>
          <Button variant="ghost" size="icon" :aria-label="`Remove ${d.name}`" @click="removing = d"><Trash2 /></Button>
        </div>
        <p v-if="d.import_error" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-danger" role="alert">
          Not added to {{ d.library_name ?? 'your library' }}: {{ d.import_error }}
          <Button variant="secondary" size="sm" @click="retryImport(d)">Try again</Button>
          <Button variant="ghost" size="sm" @click="placing = d">Change library…</Button>
        </p>
        <p v-else-if="d.imported_at" class="text-sm text-success">Added to {{ destination(d) || 'your library' }}</p>
        <p v-else-if="d.wanted_id" class="text-sm text-muted-foreground">
          {{ d.completed_at ? 'Adding to' : 'Goes to' }} {{ destination(d) }}
          <Button v-if="!d.completed_at" variant="link" size="sm" class="h-auto px-1" @click="placing = d">Change</Button>
        </p>
        <p v-else class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          Not added to a library
          <Button variant="secondary" size="sm" @click="placing = d">Choose library…</Button>
        </p>
        <div class="h-1.5 overflow-hidden rounded-full bg-surface-raised" role="progressbar" :aria-valuenow="Math.round(d.progress * 100)" aria-valuemin="0" aria-valuemax="100" :aria-label="`${d.name} progress`">
          <div class="h-full rounded-full transition-[width] duration-500" :class="d.state === 'failed' ? 'bg-danger' : d.progress >= 1 ? 'bg-success' : 'bg-info'" :style="{ width: `${d.progress * 100}%` }" />
        </div>
      </li>
    </ul>

    <Dialog v-model:open="choosingOpen">
      <DialogContent class="max-h-[80dvh] overflow-y-auto p-8 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Which one?</DialogTitle>
          <DialogDescription>{{ choosing?.download.name }}</DialogDescription>
        </DialogHeader>
        <ul class="flex flex-col gap-1">
          <li v-for="f in choosing?.videos" :key="f.index">
            <button type="button" class="flex w-full items-center justify-between gap-4 rounded-md px-3 py-2 text-left hover:bg-surface-raised focus-visible:bg-surface-raised" @click="choosing && start(choosing.download, f)">
              <span class="min-w-0 break-all">{{ f.name.split('/').pop() }}</span>
              <span class="shrink-0 text-sm text-muted-foreground tabular-nums">{{ formatBytes(f.size) }}</span>
            </button>
          </li>
        </ul>
      </DialogContent>
    </Dialog>

    <DownloadDestinationDialog v-model:open="placingOpen" :name="placing?.release_title ?? placing?.name ?? ''" skip-label="Not now" @choose="place" />

    <MediaPlayer v-if="playing" :download="playing" @close="playing = null" />

    <AlertDialog v-model:open="removeOpen">
      <AlertDialogContent class="p-8">
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {{ removing?.name }}?</AlertDialogTitle>
          <AlertDialogDescription>It stops downloading and sharing.</AlertDialogDescription>
        </AlertDialogHeader>
        <label class="flex cursor-pointer items-center gap-3 text-sm">
          <input v-model="deleteFiles" type="checkbox" class="size-4 accent-[var(--primary)]" /> Also delete the downloaded files
        </label>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction class="bg-danger text-destructive-foreground hover:bg-danger/90" @click="remove">Remove</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
