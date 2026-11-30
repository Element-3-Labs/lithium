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
      <button
        v-for="token in tokens"
        :key="token"
        type="button"
        class="rounded-full border px-2.5 py-1 font-mono text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
        @click="insert(`{${token}}`)"
      >
        {{ token }}
      </button>
      <button type="button" class="rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground" @click="insert('/')">/ folder</button>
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
