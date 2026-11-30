<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Film, Tv } from '@lucide/vue'

/**
 * Where a download's files go: a library, and the movie or show it is (guessed from the release
 * name, changeable). Emits the destination, or null for "don't add to a library".
 */
const props = defineProps<{ name: string; skipLabel: string; confirmLabel?: string }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ choose: [destination: Schemas['Destination'] | null] }>()
const api = useApi()
const { libraries, loaded, refresh } = useLibraries()

const kind = ref<'movie' | 'show'>('movie')
const query = ref('')
const matches = ref<Schemas['Discovered'][] | null>(null)
const chosen = ref<Schemas['Discovered'] | null>(null)
const libraryId = ref<number | null>(null)
const season = ref<number | ''>('')
const episodes = ref('')
const error = ref('')
const busy = ref(false)

const fitting = computed(() => libraries.value.filter((l) => l.kind === (kind.value === 'movie' ? 'movies' : 'shows')))
const library = computed(() => fitting.value.find((l) => l.id === libraryId.value))

/** The library last used for each kind, so the usual one is preselected. */
const LAST = 'lithium.download-library'
function lastLibrary(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(LAST) ?? '{}')
  } catch {
    return {}
  }
}
function pickLibrary() {
  const last = lastLibrary()[kind.value]
  libraryId.value = fitting.value.find((l) => l.id === last)?.id ?? fitting.value[0]?.id ?? null
}

/** "2", "2, 3" or "1-3" → episode numbers; empty means the whole season. */
const episodeList = computed(() => {
  const out: number[] = []
  for (const part of episodes.value.split(',').map((p) => p.trim()).filter(Boolean)) {
    const [from, to] = part.split('-').map((n) => Number(n.trim()))
    if (!Number.isInteger(from) || (to !== undefined && !Number.isInteger(to))) return null
    for (let n = from!; n <= (to ?? from!); n++) out.push(n)
  }
  return out
})

watch(open, async (isOpen) => {
  if (!isOpen) return
  error.value = ''
  chosen.value = null
  matches.value = null
  if (!loaded.value) await refresh()
  busy.value = true
  try {
    const found = await unwrap(api.GET('/api/v1/releases/identify', { params: { query: { name: props.name } } }))
    kind.value = found.kind === 'show' ? 'show' : 'movie'
    query.value = found.title
    season.value = found.season ?? ''
    episodes.value = found.episodes.join(', ')
    matches.value = found.matches
    chosen.value = found.matches[0] ?? null
  } catch (e) {
    query.value = props.name
    error.value = (e as Error).message
  } finally {
    busy.value = false
    pickLibrary()
  }
})
watch(kind, pickLibrary)

async function search() {
  busy.value = true
  error.value = ''
  try {
    matches.value = await unwrap(api.GET('/api/v1/discover/search', { params: { query: { kind: kind.value, q: query.value.trim() } } }))
    chosen.value = matches.value[0] ?? null
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}

function confirm() {
  if (!chosen.value || libraryId.value == null) return
  if (kind.value === 'show' && (season.value === '' || episodeList.value === null)) {
    error.value = season.value === '' ? 'Choose the season.' : 'Write episodes like 2, 3 or 1-3.'
    return
  }
  try {
    localStorage.setItem(LAST, JSON.stringify({ ...lastLibrary(), [kind.value]: libraryId.value }))
  } catch {
    // Remembering the library is a convenience only.
  }
  emit('choose', {
    library_id: libraryId.value,
    title: { kind: kind.value, provider_id: chosen.value.provider_id },
    season: kind.value === 'show' ? Number(season.value) : undefined,
    episodes: kind.value === 'show' ? episodeList.value ?? [] : undefined,
  })
}

const summary = computed(() => {
  if (!chosen.value || !library.value) return ''
  const what = kind.value === 'show' && season.value !== '' ? `${chosen.value.title}, season ${season.value}${episodeList.value?.length ? `, episode${episodeList.value.length > 1 ? 's' : ''} ${episodes.value}` : ''}` : chosen.value.title
  return `${what} → ${library.value.name}`
})
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle class="text-xl">Add to a library</DialogTitle>
        <DialogDescription class="break-all">{{ name }}</DialogDescription>
      </DialogHeader>

      <form id="destination-form" class="flex flex-col gap-5" @submit.prevent="confirm">
        <fieldset class="flex gap-2">
          <legend class="mb-2 text-sm font-medium">It’s a</legend>
          <label v-for="k in [{ v: 'movie', l: 'Movie' }, { v: 'show', l: 'TV show' }]" :key="k.v" class="cursor-pointer rounded-full border px-4 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-surface-raised has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-ring">
            <input v-model="kind" type="radio" :value="k.v" class="sr-only" @change="search" />{{ k.l }}
          </label>
        </fieldset>

        <div class="flex flex-col gap-2">
          <Label for="destination-query">Title</Label>
          <div class="flex gap-3">
            <Input id="destination-query" v-model="query" class="h-11" @keydown.enter.prevent="search" />
            <Button type="button" variant="secondary" class="h-11" :disabled="busy || !query.trim()" @click="search">Search</Button>
          </div>
          <p v-if="busy && !matches" class="text-sm text-muted-foreground">Looking it up…</p>
          <p v-else-if="matches && !matches.length" class="text-sm text-muted-foreground">Nothing found. Try the original title, or fewer words.</p>
          <ul v-else-if="matches" class="flex max-h-64 flex-col gap-1 overflow-y-auto" role="radiogroup" aria-label="Matches">
            <li v-for="m in matches.slice(0, 8)" :key="m.provider_id">
              <button
                type="button"
                role="radio"
                :aria-checked="chosen?.provider_id === m.provider_id"
                class="flex w-full items-center gap-4 rounded-lg border border-transparent p-2 text-left transition-colors hover:bg-surface-raised aria-checked:border-primary aria-checked:bg-surface-raised"
                @click="chosen = m"
              >
                <img v-if="m.poster_url" :src="providerImage(m.poster_url, 92)" alt="" referrerpolicy="no-referrer" loading="lazy" class="aspect-[2/3] w-10 shrink-0 rounded object-cover" />
                <span v-else class="grid aspect-[2/3] w-10 shrink-0 place-items-center rounded bg-surface-raised text-muted-foreground"><component :is="kind === 'movie' ? Film : Tv" class="size-4" /></span>
                <span class="min-w-0">
                  <span class="font-medium">{{ m.title }}</span><span v-if="m.year" class="text-muted-foreground"> ({{ m.year }})</span>
                  <span v-if="m.wanted_id != null" class="ml-2 text-sm text-muted-foreground">On your wanted list</span>
                </span>
              </button>
            </li>
          </ul>
        </div>

        <div v-if="kind === 'show'" class="flex flex-wrap gap-4">
          <div class="flex flex-col gap-2">
            <Label for="destination-season">Season</Label>
            <Input id="destination-season" v-model="season" type="number" min="0" class="h-11 w-24" />
          </div>
          <div class="flex min-w-48 flex-1 flex-col gap-2">
            <Label for="destination-episodes">Episodes</Label>
            <Input id="destination-episodes" v-model="episodes" placeholder="Whole season" class="h-11" />
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <Label for="destination-library">Library</Label>
          <p v-if="!fitting.length" class="text-sm text-danger">Add a {{ kind === 'movie' ? 'Movies' : 'TV Shows' }} library first.</p>
          <select v-else id="destination-library" v-model="libraryId" class="h-11 rounded-md border bg-transparent px-3 text-base md:text-sm">
            <option v-for="l in fitting" :key="l.id" :value="l.id">{{ l.name }}</option>
          </select>
          <p v-if="library" class="text-sm text-muted-foreground">
            {{ library.rename_imports ? 'Files are named with this library’s naming.' : 'Files keep their names, in a folder for the movie or show.' }}
          </p>
        </div>
        <p v-if="summary" class="text-sm">{{ summary }}</p>
      </form>

      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <DialogFooter>
        <Button variant="ghost" @click="emit('choose', null)">{{ skipLabel }}</Button>
        <Button type="submit" form="destination-form" :disabled="!chosen || libraryId == null">{{ confirmLabel ?? 'Add to library' }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
