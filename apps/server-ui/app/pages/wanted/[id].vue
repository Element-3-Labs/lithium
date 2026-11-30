<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { ChevronLeft, Search, Trash2 } from '@lucide/vue'
import { toast } from 'vue-sonner'

const api = useApi()
const route = useRoute()
const id = Number(route.params.id)
const entry = ref<Schemas['WantedEntry'] | null>(null)
const profiles = ref<Schemas['QualityProfile'][]>([])
const ladder = ref<Schemas['QualityLevel'][]>([])
const { libraries, loaded, refresh } = useLibraries()
/** Which manual search is open: "movie", "s1" (season packs) or "s1e2". */
const releasesFor = ref<string | null>(null)
const removing = ref(false)
const today = new Date().toISOString().slice(0, 10)

useHead({ title: () => `${entry.value?.title ?? 'Wanted'} · Lithium` })

async function load() {
  entry.value = await unwrap(api.GET('/api/v1/wanted/{id}', { params: { path: { id } } }))
}
onMounted(async () => {
  ;[profiles.value, ladder.value] = await Promise.all([unwrap(api.GET('/api/v1/quality-profiles')), unwrap(api.GET('/api/v1/qualities')), load(), loaded.value ? null : refresh()])
})
let timer: ReturnType<typeof setTimeout> | undefined
useEvents((event) => {
  if (!(event.type === 'wanted.changed' && event.data.id === id) && !event.type.startsWith('download.')) return
  clearTimeout(timer)
  timer = setTimeout(load, 500)
})

const library = computed(() => libraries.value.find((l) => l.id === entry.value?.library_id))
const fittingLibraries = computed(() => libraries.value.filter((l) => l.kind === (entry.value?.kind === 'movie' ? 'movies' : 'shows')))
async function moveTo(libraryId: number) {
  await update({ library_id: libraryId })
  if (entry.value?.library_id === libraryId) toast.success(`New downloads go to ${library.value?.name}. Files already there stay.`)
}
const libraryProfile = computed(() => profiles.value.find((p) => p.id === library.value?.quality_profile_id))
const qualityLabel = (q: string | null | undefined) => (q && q !== 'unknown' ? (ladder.value.find((l) => l.id === q)?.label ?? q) : '')
const seasons = computed(() => {
  const by = new Map<number, Schemas['TargetStatus'][]>()
  for (const e of entry.value?.episodes ?? []) by.set(e.season ?? 0, [...(by.get(e.season ?? 0) ?? []), e])
  return [...by.entries()].sort(([a], [b]) => (a === 0 ? 1 : b === 0 ? -1 : a - b))
})
function episodeStatus(e: Schemas['TargetStatus']) {
  if (e.status === 'missing' && !e.monitored) return { label: 'Not wanted', tone: 'text-muted-foreground' }
  if (e.status === 'missing' && (!e.air_date || e.air_date > today)) return { label: e.air_date ? `Airs ${formatDate(e.air_date)}` : 'Not aired yet', tone: 'text-muted-foreground' }
  return WANTED_STATUS[e.status]
}
function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

async function update(body: Schemas['UpdateWanted']) {
  try {
    entry.value = await unwrap(api.PATCH('/api/v1/wanted/{id}', { params: { path: { id } }, body }))
  } catch (e) {
    toast.error((e as Error).message)
  }
}
async function searchNow() {
  await unwrap(api.POST('/api/v1/wanted/{id}/search', { params: { path: { id } } }))
  toast.success('Searching your indexers. A download starts if a release fits.')
}
async function remove() {
  await unwrap(api.DELETE('/api/v1/wanted/{id}', { params: { path: { id } } }))
  toast.success(`${entry.value?.title} is no longer wanted. Files and downloads were kept.`)
  await navigateTo({ path: '/wanted', query: { kind: entry.value?.kind } })
}
function toggleReleases(key: string) {
  releasesFor.value = releasesFor.value === key ? null : key
}
</script>

<template>
  <div class="flex flex-col gap-10">
    <NuxtLink :to="{ path: '/wanted', query: { kind: entry?.kind } }" class="flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"><ChevronLeft class="size-4" /> Wanted</NuxtLink>

    <div v-if="!entry" class="flex gap-8"><Skeleton class="aspect-[2/3] w-44 rounded-lg" /><Skeleton class="h-24 flex-1 rounded-lg" /></div>
    <template v-else>
      <header class="flex flex-col gap-8 sm:flex-row">
        <img v-if="entry.poster_url" :src="providerImage(entry.poster_url)" :alt="entry.title" referrerpolicy="no-referrer" class="aspect-[2/3] w-44 shrink-0 rounded-lg object-cover shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)]" />
        <div class="flex min-w-0 flex-1 flex-col gap-6">
          <div>
            <h1 class="text-3xl font-semibold tracking-tight">{{ entry.title }} <span v-if="entry.year" class="font-normal text-muted-foreground">{{ entry.year }}</span></h1>
            <p class="mt-2" :class="WANTED_STATUS[entry.status].tone">
              <template v-if="entry.kind === 'show' && entry.missing">{{ plural(entry.missing, 'episode') }} missing</template>
              <template v-else>{{ WANTED_STATUS[entry.status].label }}</template>
              <template v-if="qualityLabel(entry.quality)"> · {{ qualityLabel(entry.quality) }}</template>
            </p>
          </div>
          <div class="flex flex-wrap gap-x-8 gap-y-4">
            <div class="flex flex-col gap-2">
              <Label for="wanted-library">Library</Label>
              <select id="wanted-library" :value="entry.library_id" class="h-10 rounded-md border bg-transparent px-3 text-base md:text-sm" @change="moveTo(Number(($event.target as HTMLSelectElement).value))">
                <option v-for="l in fittingLibraries" :key="l.id" :value="l.id">{{ l.name }}</option>
              </select>
            </div>
            <div class="flex flex-col gap-2">
              <Label for="wanted-monitor">{{ entry.kind === 'show' ? 'Episodes to get' : 'Get it' }}</Label>
              <select id="wanted-monitor" :value="entry.monitor" class="h-10 rounded-md border bg-transparent px-3 text-base md:text-sm" @change="update({ monitor: ($event.target as HTMLSelectElement).value })">
                <template v-if="entry.kind === 'show'">
                  <option value="all">All episodes</option>
                  <option value="future">Only new episodes</option>
                  <option value="none">None</option>
                </template>
                <template v-else>
                  <option value="all">Yes, and upgrade it</option>
                  <option value="none">Not now</option>
                </template>
              </select>
            </div>
            <div class="flex flex-col gap-2">
              <Label for="wanted-profile">Quality</Label>
              <select id="wanted-profile" :value="entry.quality_profile_id ?? ''" class="h-10 rounded-md border bg-transparent px-3 text-base md:text-sm" @change="update({ quality_profile_id: ($event.target as HTMLSelectElement).value ? Number(($event.target as HTMLSelectElement).value) : null })">
                <option value="">Library default{{ libraryProfile ? ` (${libraryProfile.name})` : '' }}</option>
                <option v-for="p in profiles" :key="p.id" :value="p.id">{{ p.name }}</option>
              </select>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button :disabled="entry.monitor === 'none'" @click="searchNow"><Search /> Search now</Button>
            <Button v-if="entry.kind === 'movie'" variant="secondary" :aria-expanded="releasesFor === 'movie'" @click="toggleReleases('movie')">Choose a release</Button>
            <Button variant="ghost" class="text-danger hover:text-danger" @click="removing = true"><Trash2 /> Remove from wanted</Button>
          </div>
        </div>
      </header>

      <section v-if="releasesFor === 'movie'" aria-label="Releases" class="rounded-xl bg-surface p-6">
        <ReleaseList :wanted-id="entry.id" @grabbed="load" />
      </section>

      <section v-for="[season, episodes] in seasons" :key="season" :aria-labelledby="`season-${season}`" class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 :id="`season-${season}`" class="text-xl font-semibold">{{ season === 0 ? 'Specials' : `Season ${season}` }}</h2>
          <Button variant="ghost" size="sm" :aria-expanded="releasesFor === `s${season}`" @click="toggleReleases(`s${season}`)">Find season packs</Button>
        </div>
        <div v-if="releasesFor === `s${season}`" class="rounded-xl bg-surface p-6"><ReleaseList :wanted-id="entry.id" :season="season" @grabbed="load" /></div>
        <ul class="flex flex-col rounded-xl bg-surface">
          <li v-for="e in episodes" :key="`${e.season}-${e.episode}`" class="border-b px-5 py-3 last:border-b-0">
            <div class="flex items-center gap-4">
              <input type="checkbox" :checked="e.monitored" class="size-4 shrink-0 accent-[var(--primary)]" :aria-label="`Get ${episodeCode(e.season, e.episode)}`" @change="update({ episodes: [{ season: e.season ?? 0, episode: e.episode ?? 0, monitored: ($event.target as HTMLInputElement).checked }] })" />
              <div class="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                <p class="truncate sm:flex-1" :class="{ 'text-muted-foreground': !e.monitored }"><span class="mr-3 text-sm text-muted-foreground tabular-nums">{{ episodeCode(e.season, e.episode) }}</span>{{ e.title }}</p>
                <p class="text-sm" :class="episodeStatus(e).tone">{{ episodeStatus(e).label }}<template v-if="qualityLabel(e.quality)"> · {{ qualityLabel(e.quality) }}</template></p>
              </div>
              <Button variant="ghost" size="sm" :aria-expanded="releasesFor === `s${e.season}e${e.episode}`" @click="toggleReleases(`s${e.season}e${e.episode}`)">Releases</Button>
            </div>
            <div v-if="releasesFor === `s${e.season}e${e.episode}`" class="mt-3"><ReleaseList :wanted-id="entry.id" :season="e.season" :episode="e.episode" @grabbed="load" /></div>
          </li>
        </ul>
      </section>
    </template>

    <AlertDialog v-model:open="removing">
      <AlertDialogContent class="p-8">
        <AlertDialogHeader>
          <AlertDialogTitle>Stop wanting {{ entry?.title }}?</AlertDialogTitle>
          <AlertDialogDescription>Lithium stops looking for it. Files in your library and downloads in progress are kept.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction class="bg-danger text-destructive-foreground hover:bg-danger/90" @click="remove">Remove</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
