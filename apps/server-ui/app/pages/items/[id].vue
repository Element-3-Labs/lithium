<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Check, Ellipsis, Play, RotateCcw } from '@lucide/vue'
import { toast } from 'vue-sonner'
import HeroThumb from '~/components/HeroThumb.vue'

// One page instance per item, so moving between items (show → season) transitions too.
definePageMeta({ key: (route) => route.fullPath })

const route = useRoute()
const api = useApi()
const { isAdmin } = useSession()
const advanced = useAdvanced()
const id = computed(() => Number(route.params.id))
const heroNamed = useHeroDetail(id.value)
const heading = ref<HTMLElement | null>(null)
/** Episode thumbnails by item id, so opening a row moves its picture. */
const thumbs: Record<number, InstanceType<typeof HeroThumb> | null> = {}
const item = ref<Schemas['ItemDetail'] | null>(null)
const children = ref<Schemas['Item'][]>([])
const playing = ref<{ item: Schemas['ItemDetail']; fileId: number } | null>(null)
const notFound = ref(false)
const matchId = ref('')
const rating = reactive({ content_rating: '', min_age: '' })
const matchOpen = ref(false)
const ratingOpen = ref(false)
/** For shows and seasons: the episode to play next (in progress, else first unwatched, else first). */
const nextUp = ref<Schemas['Item'] | null>(null)

useHead({ title: () => `${item.value?.title ?? 'Item'} · Lithium` })
useArtworkTheme(() => item.value?.colors)

const playable = computed(() => !!item.value && ['movie', 'episode', 'track', 'video'].includes(item.value.kind))
const ratable = computed(() => !!item.value && ['movie', 'show'].includes(item.value.kind))
const matchable = computed(() => !!item.value && ['movie', 'show', 'artist', 'album'].includes(item.value.kind))
const facts = computed(() => {
  const i = item.value
  if (!i) return []
  return [
    i.year,
    formatRuntime(i.runtime),
    ...i.studios.slice(0, 1),
    i.kind === 'episode' && i.index_number != null ? `Episode ${i.index_number}` : null,
    i.air_date && i.kind === 'episode' ? new Date(i.air_date).toLocaleDateString('en-US', { dateStyle: 'medium' }) : null,
    i.child_count ? plural(i.child_count, { show: 'season', season: 'episode', artist: 'album', album: 'track' }[i.kind as string] ?? 'item') : null,
    ...i.genres.slice(0, 3),
  ].filter(Boolean)
})
const childrenHeading = computed(
  () => ({ show: 'Seasons', season: 'Episodes', artist: 'Albums', album: 'Tracks' } as Record<string, string>)[item.value?.kind ?? ''] ?? 'Contents',
)
const nextUpLabel = computed(() => {
  const episode = nextUp.value
  if (!episode) return ''
  const season = item.value?.kind === 'season' ? item.value.index_number : seasonOf.value
  const code = season != null && episode.index_number != null ? `S${season} · E${episode.index_number}` : episode.title
  return episode.position > 0 && !episode.watched ? `Resume ${code} from ${formatDuration(episode.position)}` : `Play ${code}`
})
const seasonOf = ref<number | null>(null)
const resumeLabel = computed(() => (item.value && item.value.position > 0 && !item.value.watched ? `Resume from ${formatDuration(item.value.position)}` : 'Play'))

async function load() {
  notFound.value = false
  try {
    item.value = await unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id: id.value } } }))
    children.value = item.value.child_count ? await unwrap(api.GET('/api/v1/items/{id}/children', { params: { path: { id: id.value } } })) : []
    await findNextUp()
  } catch (e) {
    if ((e as ApiError).status === 404) notFound.value = true
    else throw e
  }
}

function pickEpisode(episodes: Schemas['Item'][]) {
  return episodes.find((e) => e.position > 0 && !e.watched) ?? episodes.find((e) => !e.watched) ?? episodes[0] ?? null
}

async function findNextUp() {
  nextUp.value = null
  seasonOf.value = null
  if (item.value?.kind === 'season') nextUp.value = pickEpisode(children.value)
  if (item.value?.kind !== 'show') return
  const season = children.value.find((s) => (s.unwatched_count ?? 0) > 0 && (s.index_number ?? 0) > 0) ?? children.value.find((s) => (s.index_number ?? 0) > 0) ?? children.value[0]
  if (!season) return
  const episodes = await unwrap(api.GET('/api/v1/items/{id}/children', { params: { path: { id: season.id } } }))
  seasonOf.value = season.index_number ?? null
  nextUp.value = pickEpisode(episodes)
}

async function play(target: Schemas['Item'] | Schemas['ItemDetail']) {
  const detail = 'files' in target ? target : await unwrap(api.GET('/api/v1/items/{id}', { params: { path: { id: target.id } } }))
  const file = detail.files[0]
  if (!file) return toast.error('This item has no file to play.')
  playing.value = { item: detail, fileId: file.id }
}

async function setWatched(watched: boolean) {
  const path = { params: { path: { id: id.value } } }
  await unwrap(watched ? api.PUT('/api/v1/items/{id}/watched', path) : api.DELETE('/api/v1/items/{id}/watched', path))
  await load()
}

async function refreshMetadata(mode: 'missing' | 'replace') {
  const { items } = await unwrap(api.POST('/api/v1/items/{id}/metadata/refresh', { params: { path: { id: id.value }, query: { mode } } }))
  toast(items ? 'Refreshing info. The page updates when it’s done.' : 'Nothing is missing here.')
}

async function matchTo() {
  try {
    item.value = await unwrap(api.PUT('/api/v1/items/{id}/metadata/match', { params: { path: { id: id.value } }, body: { provider_id: matchId.value.trim() } }))
    matchId.value = ''
    matchOpen.value = false
    toast.success('Matched.')
  } catch (e) {
    toast.error((e as Error).message)
  }
}

async function saveRating() {
  try {
    const body = { content_rating: rating.content_rating.trim(), min_age: rating.min_age === '' ? undefined : Number(rating.min_age) }
    const updated = await unwrap(api.PUT('/api/v1/items/{id}/rating', { params: { path: { id: id.value } }, body }))
    if (item.value) item.value = { ...item.value, ...updated }
    Object.assign(rating, { content_rating: '', min_age: '' })
    ratingOpen.value = false
    toast.success(`Rated ${updated.content_rating} (ages ${updated.min_age}+).`)
  } catch (e) {
    toast.error((e as Error).message)
  }
}

async function resetRating() {
  const updated = await unwrap(api.DELETE('/api/v1/items/{id}/rating', { params: { path: { id: id.value } } }))
  if (item.value) item.value = { ...item.value, ...updated }
  ratingOpen.value = false
  toast('Using the provider’s rating again. It updates shortly.')
}

useEvents((event) => {
  if (event.type === 'metadata.updated' && item.value && event.data.library_id === item.value.library_id) load()
})

/** Loads the poster at the size shown, so the page transitions in with it. */
async function preloadPoster() {
  if (!item.value?.poster_url) return
  const image = new Image()
  image.src = `${item.value.poster_url}&width=640`
  await image.decode().catch(() => {})
}

// Keyboard and D-pad users land on the page's title.
onMounted(() => watch(heading, (h) => h?.focus({ preventScroll: true }), { immediate: true }))

// The page appears with its content when it arrives quickly (the transition waits for this),
// else with its skeleton after 400 ms, filling in when the data comes.
await settleWithin(load().then(preloadPoster))
</script>

<template>
  <div v-if="notFound" class="rounded-xl bg-surface p-10">
    <h1 class="text-xl font-semibold">This isn’t available</h1>
    <p class="mt-2 text-muted-foreground">It may have been removed, or it isn’t shared with you.</p>
  </div>

  <article v-else-if="item" class="flex flex-col gap-14">
    <FocusBackdrop :item="item" />
    <header class="grid gap-10 md:grid-cols-[minmax(12rem,18rem)_1fr] md:items-end">
      <div class="overflow-hidden rounded-xl bg-surface-raised shadow-[0_24px_48px_-16px_rgb(0_0_0/0.7)]" :style="heroNamed ? { viewTransitionName: 'poster' } : undefined" :class="['artist', 'album', 'track'].includes(item.kind) ? 'aspect-square' : ['episode', 'video'].includes(item.kind) ? 'aspect-video' : 'aspect-[2/3]'">
        <img v-if="item.poster_url" :src="`${item.poster_url}&width=640`" :alt="item.title" class="size-full object-cover" />
      </div>
      <div class="flex flex-col gap-5">
        <h1 ref="heading" tabindex="-1" class="text-4xl font-semibold tracking-tight text-balance outline-none md:text-5xl">{{ item.title }}</h1>
        <p v-if="facts.length || item.content_rating" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
          <span v-if="item.content_rating" class="rounded-sm border border-current px-1.5 text-sm leading-6" :title="item.min_age != null ? `Ages ${item.min_age} and up` : undefined">{{ item.content_rating }}</span>
          <span v-if="facts.length">{{ facts.join(' · ') }}</span>
        </p>
        <ScoreChips :scores="item.scores" />
        <p v-if="item.tagline" class="text-lg text-foreground/80 italic">{{ item.tagline }}</p>
        <p v-if="item.overview" class="max-w-[68ch] text-lg leading-relaxed text-foreground/90">{{ item.overview }}</p>
        <div class="flex flex-wrap gap-3 pt-2">
          <Button v-if="playable" size="lg" @click="play(item)"><Play class="fill-current" /> {{ resumeLabel }}</Button>
          <Button v-else-if="nextUp" size="lg" @click="play(nextUp)"><Play class="fill-current" /> {{ nextUpLabel }}</Button>
          <Button v-if="playable && item.position > 0 && !item.watched" size="lg" variant="secondary" @click="play({ ...item, position: 0 })"><RotateCcw /> From the start</Button>
          <Button size="lg" variant="secondary" @click="setWatched(!item.watched)">
            <Check /> {{ item.watched ? 'Mark unwatched' : playable ? 'Mark watched' : 'Mark all watched' }}
          </Button>
          <DropdownMenu v-if="isAdmin && matchable">
            <DropdownMenuTrigger as-child>
              <Button size="lg" variant="secondary" aria-label="More actions"><Ellipsis /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" class="w-60">
              <DropdownMenuLabel class="text-xs font-normal text-muted-foreground">Refresh info</DropdownMenuLabel>
              <DropdownMenuItem @select="refreshMetadata('missing')">Fill in missing info</DropdownMenuItem>
              <DropdownMenuItem @select="refreshMetadata('replace')">Replace all info</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem @select="matchOpen = true">Fix match…</DropdownMenuItem>
              <DropdownMenuItem v-if="ratable" @select="ratingOpen = true">Change rating…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>

    <section v-if="children.length" aria-labelledby="children">
      <h2 id="children" class="mb-6 text-2xl font-semibold tracking-tight">
        {{ childrenHeading }}
      </h2>
      <ol v-if="item.kind === 'season' || item.kind === 'album'" class="flex flex-col gap-2">
        <li v-for="child in children" :key="child.id">
          <div class="flex items-center gap-5 rounded-lg bg-surface/80 px-5 py-4 transition-colors hover:bg-surface-raised">
            <span class="w-8 text-right text-muted-foreground">{{ child.index_number }}</span>
            <HeroThumb v-if="child.poster_url && item.kind === 'season'" :ref="(c) => (thumbs[child.id] = c as InstanceType<typeof HeroThumb> | null)" :id="child.id" :src="`${child.poster_url}&width=320`" />
            <NuxtLink :to="`/items/${child.id}`" class="min-w-0 flex-1" @click="thumbs[child.id]?.claim()">
              <p class="truncate font-medium">{{ child.title }}</p>
              <p v-if="child.overview" class="truncate text-sm text-muted-foreground">{{ child.overview }}</p>
            </NuxtLink>
            <Check v-if="child.watched" class="size-5 text-primary" aria-label="Watched" />
            <Button variant="ghost" size="icon" :aria-label="`Play ${child.title}`" @click="play(child)"><Play class="fill-current" /></Button>
          </div>
        </li>
      </ol>
      <div v-else class="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-6 gap-y-10">
        <PosterTile v-for="child in children" :key="child.id" :item="child" />
      </div>
    </section>

    <CastRow :credits="item.credits" />

    <section v-if="advanced && (item.files.length || (isAdmin && matchable))" class="flex flex-col gap-6 rounded-xl bg-surface p-8" aria-labelledby="details">
      <h2 id="details" class="text-lg font-semibold">Details</h2>
      <dl class="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
        <template v-for="file in item.files" :key="file.id">
          <dt class="text-muted-foreground">File</dt>
          <dd class="break-all">{{ file.file_name }} · {{ formatBytes(file.size) }}</dd>
        </template>
        <dt class="text-muted-foreground">Metadata</dt>
        <dd>{{ item.metadata_status }}</dd>
        <dt class="text-muted-foreground">Poster</dt>
        <dd>{{ item.local_files.poster ? `From your folder: ${item.local_files.poster}` : item.poster_url ? 'Downloaded' : 'None' }}</dd>
        <template v-if="item.local_files.backdrop">
          <dt class="text-muted-foreground">Backdrop</dt>
          <dd>From your folder: {{ item.local_files.backdrop }}</dd>
        </template>
        <template v-if="item.local_files.nfo">
          <dt class="text-muted-foreground">Info file</dt>
          <dd>{{ item.local_files.nfo }} (its info comes first)</dd>
        </template>
        <template v-if="ratable">
          <dt class="text-muted-foreground">Rating</dt>
          <dd>{{ item.content_rating ? `${item.content_rating} · ages ${item.min_age}+ · ${item.rating_source === 'manual' ? 'set by hand' : 'automatic'}` : 'Unrated (hidden from kids profiles)' }}</dd>
        </template>
        <template v-for="(value, provider) in item.external_ids" :key="provider">
          <dt class="text-muted-foreground">{{ provider }}</dt>
          <dd>{{ value }}</dd>
        </template>
      </dl>
    </section>

    <Dialog v-model:open="matchOpen">
      <DialogContent class="p-8 sm:max-w-md">
        <DialogHeader>
          <DialogTitle class="text-xl">Fix match</DialogTitle>
          <DialogDescription>If this shows the wrong {{ item.kind }}, give the id it has at {{ { movie: 'TMDB', show: 'TVmaze', artist: 'MusicBrainz', album: 'MusicBrainz' }[item.kind as string] }}. It’s the number (or code) in the address of its page there.</DialogDescription>
        </DialogHeader>
        <form id="match-form" class="flex flex-col gap-2 py-2" @submit.prevent="matchTo">
          <Label for="match-id">{{ { movie: 'TMDB id', show: 'TVmaze id', artist: 'MusicBrainz id', album: 'MusicBrainz id' }[item.kind as string] }}</Label>
          <Input id="match-id" v-model="matchId" required class="h-11" />
        </form>
        <DialogFooter>
          <Button variant="ghost" @click="matchOpen = false">Cancel</Button>
          <Button type="submit" form="match-form">Match</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog v-model:open="ratingOpen">
      <DialogContent class="p-8 sm:max-w-md">
        <DialogHeader>
          <DialogTitle class="text-xl">Change rating</DialogTitle>
          <DialogDescription>
            {{ item.content_rating ? `Now ${item.content_rating}, ages ${item.min_age}+ (${item.rating_source === 'manual' ? 'set by hand' : 'automatic: from your .nfo file or TMDB'}).` : 'Unrated: hidden from kids profiles.' }}
            A rating set here is never replaced by a refresh.
          </DialogDescription>
        </DialogHeader>
        <form id="rating-form" class="flex flex-wrap items-end gap-3 py-2" @submit.prevent="saveRating">
          <div class="flex flex-col gap-2">
            <Label for="rating">Rating</Label>
            <Input id="rating" v-model="rating.content_rating" required maxlength="20" placeholder="PG-13, 12, TV-Y7…" class="h-11 w-44" />
          </div>
          <div class="flex flex-col gap-2">
            <Label for="rating-age">Ages <span class="font-normal text-muted-foreground">(if not standard)</span></Label>
            <Input id="rating-age" v-model="rating.min_age" type="number" min="0" max="21" class="h-11 w-28" />
          </div>
        </form>
        <DialogFooter class="sm:justify-between">
          <Button v-if="item.rating_source === 'manual'" variant="ghost" @click="resetRating">Use the provider’s rating</Button>
          <span v-else />
          <div class="flex gap-2">
            <Button variant="ghost" @click="ratingOpen = false">Cancel</Button>
            <Button type="submit" form="rating-form">Save rating</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <MediaPlayer v-if="playing" :item="playing.item" :file-id="playing.fileId" @close="playing = null; load()" />
  </article>

  <div v-else class="grid gap-10 md:grid-cols-[18rem_1fr]"><Skeleton class="aspect-[2/3] rounded-xl" /><Skeleton class="h-40 rounded-xl" /></div>
</template>
