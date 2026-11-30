<script setup lang="ts">
/**
 * A naming template: the text field, buttons that insert tokens where the cursor is, and a live
 * preview of where a sample movie or episode would go, warning when Lithium wouldn't recognize it.
 */
const props = defineProps<{ id: string; label: string; kind: 'movie' | 'show'; placeholder?: string }>()
const template = defineModel<string>({ required: true })
const api = useApi()
const wrapper = ref<HTMLElement | null>(null)

const tokens = computed(() =>
  props.kind === 'movie'
    ? ['title', 'year', 'edition', 'quality', 'resolution', 'source', 'tmdb', 'imdb']
    : ['show', 'season', 'episode', 'episode_title', 'year', 'quality', 'resolution', 'episodes', 'tvdb', 'imdb'],
)

/** What each token gives, for the sample movie (Dune) or episode (Breaking Bad S01E02). */
const examples: Record<string, string> = {
  title: 'Dune',
  show: 'Breaking Bad',
  year: props.kind === 'movie' ? '2021' : '2008',
  edition: 'Extended, Director’s Cut… (empty if none)',
  quality: props.kind === 'movie' ? 'Blu-ray 2160p' : 'HDTV 720p',
  resolution: props.kind === 'movie' ? '2160p' : '720p',
  source: 'Blu-ray, WEB-DL, HDTV…',
  season: '01 · {season:1} gives 1',
  episode: '02 · {episode:1} gives 2',
  episodes: '02, or 02-03 for a double episode',
  episode_title: 'Cat’s in the Bag',
  tmdb: '438631',
  imdb: props.kind === 'movie' ? 'tt1160419' : 'tt0903747',
  tvdb: '81189',
}

function insert(text: string) {
  const input = wrapper.value?.querySelector('input')
  const value = template.value
  const start = input?.selectionStart ?? value.length
  const end = input?.selectionEnd ?? value.length
  template.value = value.slice(0, start) + text + value.slice(end)
  nextTick(() => {
    input?.focus()
    input?.setSelectionRange(start + text.length, start + text.length)
  })
}

const preview = reactive({ path: '', recognized: true, error: '' })
let timer: ReturnType<typeof setTimeout> | undefined
async function refresh() {
  const text = template.value.trim() || props.placeholder || ''
  if (!text) return Object.assign(preview, { path: '', recognized: true, error: '' })
  const key = props.kind === 'movie' ? 'movie_template' : 'episode_template'
  try {
    const shown = await unwrap(api.POST('/api/v1/settings/downloads/preview', { body: { [key]: text } }))
    Object.assign(preview, {
      path: (props.kind === 'movie' ? shown.movie : shown.episode) ?? '',
      recognized: (props.kind === 'movie' ? shown.movie_recognized : shown.episode_recognized) ?? true,
      error: '',
    })
  } catch (e) {
    Object.assign(preview, { path: '', recognized: true, error: (e as Error).message })
  }
}
watch(
  () => [template.value, props.placeholder],
  () => {
    clearTimeout(timer)
    timer = setTimeout(refresh, 300)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div ref="wrapper" class="flex flex-col gap-2">
    <Label :for="id">{{ label }}</Label>
    <Input :id="id" v-model="template" spellcheck="false" :placeholder="placeholder" class="h-11 font-mono text-sm" />
    <div class="flex flex-wrap gap-1.5" role="group" :aria-label="`Insert into ${label}`">
      <span v-for="token in tokens" :key="token" class="group relative">
        <button
          type="button"
          class="rounded-full border px-2.5 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
          :aria-describedby="`${id}-${token}-example`"
          @click="insert(`{${token}}`)"
        >
          {{ token }}
        </button>
        <span
          :id="`${id}-${token}-example`"
          role="tooltip"
          class="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-max max-w-64 -translate-x-1/2 rounded-md border bg-surface-raised px-3 py-1.5 text-xs text-foreground shadow-lg group-hover:block group-focus-within:block"
        >
          e.g. {{ examples[token] }}
        </span>
      </span>
      <span class="group relative">
        <button type="button" class="rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground" :aria-describedby="`${id}-folder-example`" @click="insert('/')">/ folder</button>
        <span
          :id="`${id}-folder-example`"
          role="tooltip"
          class="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-max max-w-64 -translate-x-1/2 rounded-md border bg-surface-raised px-3 py-1.5 text-xs text-foreground shadow-lg group-hover:block group-focus-within:block"
        >
          Starts a folder: {{ kind === 'movie' ? '{title}/{title} → Dune/Dune' : '{show}/{season} → Breaking Bad/01' }}
        </span>
      </span>
    </div>
    <p v-if="preview.error" class="text-sm text-danger" role="alert">{{ preview.error }}</p>
    <template v-else-if="preview.path">
      <p class="truncate font-mono text-sm text-muted-foreground" :title="preview.path">→ {{ preview.path }}</p>
      <p v-if="!preview.recognized" class="text-sm text-warning" role="status">
        Lithium won’t recognize {{ kind === 'movie' ? 'the movie' : 'episodes' }} laid out like this.
        {{ kind === 'movie' ? 'Keep the title and year in the name or folder.' : 'Put the season in a folder, or S{season}E{episode} in the name.' }}
      </p>
    </template>
  </div>
</template>
