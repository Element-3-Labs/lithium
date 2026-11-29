<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

/** Finds subtitles for a file on OpenSubtitles and downloads one to the server. */
const props = defineProps<{ fileId: number }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ added: [language: string] }>()
const api = useApi()
const { user } = useSession()
const language = ref('eng')
const results = ref<Schemas['Found'][] | null>(null)
const error = ref('')
const busy = ref(false)
const languageChoices = PREFERRED_LANGUAGES.map((code) => ({ code, name: languageName(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name))

watch(open, (shown) => {
  if (!shown) return
  language.value = user.value?.subtitle_language || user.value?.audio_language || 'eng'
  void search()
})

async function search() {
  results.value = null
  error.value = ''
  try {
    results.value = await unwrap(api.GET('/api/v1/files/{id}/subtitles/search', { params: { path: { id: props.fileId }, query: { language: language.value } } }))
  } catch (e) {
    error.value = (e as Error).message
  }
}

async function use(found: Schemas['Found']) {
  busy.value = true
  try {
    await unwrap(
      api.POST('/api/v1/files/{id}/subtitles', {
        params: { path: { id: props.fileId } },
        body: { provider_file_id: found.provider_file_id, language: found.language, release: found.release, forced: found.forced, hearing_impaired: found.hearing_impaired },
      }),
    )
    toast.success(`${languageName(found.language) ?? found.language} subtitles added.`)
    open.value = false
    emit('added', found.language)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[85dvh] overflow-y-auto p-8 sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Find subtitles</DialogTitle>
        <DialogDescription>From OpenSubtitles. They're kept on the server, and your media folders aren't changed.</DialogDescription>
      </DialogHeader>
      <form class="flex gap-3" @submit.prevent="search">
        <select v-model="language" aria-label="Language" class="h-11 flex-1 rounded-md border bg-transparent px-3 text-base md:text-sm" @change="search">
          <option v-for="l in languageChoices" :key="l.code" :value="l.code">{{ l.name }}</option>
        </select>
        <Button type="submit" variant="secondary" class="h-11">Search again</Button>
      </form>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <div v-else-if="!results" class="flex flex-col gap-2" aria-busy="true"><Skeleton v-for="n in 3" :key="n" class="h-14 rounded-md" /></div>
      <p v-else-if="!results.length" class="text-muted-foreground">None found in {{ languageName(language) ?? language }}.</p>
      <ul v-else class="flex flex-col gap-1">
        <li v-for="r in results.slice(0, 30)" :key="r.provider_file_id" class="flex items-center gap-4 rounded-md px-3 py-2 odd:bg-background">
          <span class="min-w-0 flex-1">
            <span class="block break-all text-sm">{{ r.release || 'Untitled' }}</span>
            <span class="text-xs text-muted-foreground">
              <span v-if="r.exact" class="text-success">Made for this file · </span>{{ plural(r.downloads, 'download') }}<template v-if="r.hearing_impaired"> · for the hard of hearing</template><template v-if="r.forced"> · foreign parts only</template>
            </span>
          </span>
          <Button size="sm" :variant="r.exact ? 'default' : 'secondary'" :disabled="busy" @click="use(r)">Use</Button>
        </li>
      </ul>
    </DialogContent>
  </Dialog>
</template>
