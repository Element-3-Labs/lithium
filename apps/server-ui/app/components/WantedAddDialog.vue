<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { Film, Tv } from '@lucide/vue'
import { toast } from 'vue-sonner'

/** Find a movie (TMDB) or show (TVmaze) and put it on the wanted list. */
const props = defineProps<{ kind: 'movie' | 'show'; preset?: Schemas['Discovered'] | null }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ added: [entry: Schemas['WantedEntry']] }>()
const api = useApi()
const { libraries, loaded, refresh } = useLibraries()

const query = ref('')
const results = ref<Schemas['Discovered'][] | null>(null)
const searching = ref(false)
const chosen = ref<Schemas['Discovered'] | null>(null)
const form = reactive({ library_id: null as number | null, monitor: 'all', search: true })
const error = ref('')
const saving = ref(false)
const fitting = computed(() => libraries.value.filter((l) => l.kind === (props.kind === 'movie' ? 'movies' : 'shows')))
const noun = computed(() => (props.kind === 'movie' ? 'movie' : 'show'))

watch(open, async (isOpen) => {
  if (!isOpen) return
  Object.assign(form, { library_id: null, monitor: 'all', search: true })
  query.value = ''
  results.value = null
  chosen.value = props.preset ?? null
  error.value = ''
  if (!loaded.value) await refresh()
  form.library_id = fitting.value[0]?.id ?? null
})

async function search() {
  searching.value = true
  error.value = ''
  try {
    results.value = await unwrap(api.GET('/api/v1/discover/search', { params: { query: { kind: props.kind, q: query.value.trim() } } }))
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    searching.value = false
  }
}

async function add() {
  if (!chosen.value || form.library_id == null) return
  saving.value = true
  error.value = ''
  try {
    const entry = await unwrap(
      api.POST('/api/v1/wanted', {
        body: { kind: props.kind, provider_id: chosen.value.provider_id, library_id: form.library_id, monitor: form.monitor, search: form.search },
      }),
    )
    toast.success(form.search && form.monitor !== 'none' ? `${entry.title} added. Lithium is looking for it.` : `${entry.title} added.`)
    emit('added', entry)
    open.value = false
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90dvh] overflow-y-auto p-8 sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle class="text-xl">{{ chosen ? `Add ${chosen.title}` : `Add a ${noun}` }}</DialogTitle>
        <DialogDescription>
          {{ chosen ? 'Choose where it goes and what to look for.' : kind === 'movie' ? 'Search TMDB by title.' : 'Search TVmaze by name.' }}
        </DialogDescription>
      </DialogHeader>

      <template v-if="!chosen">
        <form class="flex gap-3" @submit.prevent="search">
          <Input v-model="query" required :aria-label="`${noun} title`" :placeholder="kind === 'movie' ? 'The Matrix' : 'Breaking Bad'" class="h-11" />
          <Button type="submit" variant="secondary" class="h-11" :disabled="searching">Search</Button>
        </form>
        <p v-if="results && !results.length" class="text-muted-foreground">Nothing found. Try the original title, or fewer words.</p>
        <ul v-else-if="results" class="flex flex-col gap-1">
          <li v-for="r in results" :key="r.provider_id">
            <button
              type="button"
              class="flex w-full items-start gap-4 rounded-lg p-2 text-left transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised disabled:opacity-60"
              :disabled="r.wanted_id != null"
              @click="chosen = r"
            >
              <img v-if="r.poster_url" :src="providerImage(r.poster_url, 92)" alt="" referrerpolicy="no-referrer" loading="lazy" class="aspect-[2/3] w-12 shrink-0 rounded object-cover" />
              <span v-else class="grid aspect-[2/3] w-12 shrink-0 place-items-center rounded bg-surface-raised text-muted-foreground"><component :is="kind === 'movie' ? Film : Tv" class="size-5" /></span>
              <span class="min-w-0">
                <span class="font-medium">{{ r.title }}</span>
                <span v-if="r.year" class="text-muted-foreground"> ({{ r.year }})</span>
                <span v-if="r.wanted_id != null" class="ml-2 text-sm text-muted-foreground">Already wanted</span>
                <span v-if="r.overview" class="mt-1 line-clamp-2 block text-sm text-muted-foreground">{{ r.overview }}</span>
              </span>
            </button>
          </li>
        </ul>
      </template>

      <form v-else id="wanted-form" class="flex flex-col gap-5" @submit.prevent="add">
        <div class="flex flex-col gap-2">
          <Label for="wanted-library">Library</Label>
          <p v-if="!fitting.length" class="text-sm text-danger">Add a {{ kind === 'movie' ? 'Movies' : 'TV Shows' }} library first.</p>
          <select v-else id="wanted-library" v-model="form.library_id" required class="h-11 rounded-md border bg-transparent px-3 text-base md:text-sm">
            <option v-for="l in fitting" :key="l.id" :value="l.id">{{ l.name }}</option>
          </select>
        </div>
        <fieldset v-if="kind === 'show'" class="flex flex-col gap-2">
          <legend class="mb-2 text-sm font-medium">Episodes to get</legend>
          <label v-for="m in [{ value: 'all', label: 'All episodes' }, { value: 'future', label: 'Only new episodes, from now on' }, { value: 'none', label: 'None for now' }]" :key="m.value" class="flex cursor-pointer items-center gap-3 py-1">
            <input v-model="form.monitor" type="radio" :value="m.value" class="accent-[var(--primary)]" />{{ m.label }}
          </label>
        </fieldset>
        <label v-if="form.monitor !== 'none'" class="flex cursor-pointer items-center gap-3 text-sm">
          <input v-model="form.search" type="checkbox" class="size-4 accent-[var(--primary)]" /> Start looking right away
        </label>
      </form>

      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <DialogFooter v-if="chosen">
        <Button v-if="!preset" variant="ghost" @click="chosen = null">Back</Button>
        <Button type="submit" form="wanted-form" :disabled="saving || !fitting.length">Add {{ noun }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
