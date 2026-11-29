<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

useHead({ title: 'Posters and info · Lithium' })
const api = useApi()
const settings = ref<Schemas['MetadataSettings'] | null>(null)
const key = ref('')
const language = ref('en-US')
const error = ref('')
const advanced = useAdvanced()

onMounted(async () => {
  settings.value = await unwrap(api.GET('/api/v1/settings/metadata'))
  language.value = settings.value.language
})

async function save(body: { tmdb_api_key?: string; language?: string }) {
  error.value = ''
  try {
    settings.value = await unwrap(api.PUT('/api/v1/settings/metadata', { body }))
    key.value = ''
    toast.success(body.tmdb_api_key ? 'Key saved. Lithium is fetching movie posters now.' : 'Saved.')
  } catch (e) {
    error.value = (e as Error).message
  }
}
</script>

<template>
  <SettingsLayout title="Posters and info" description="Where Lithium gets artwork and descriptions. TV shows and music need nothing from you.">
    <form class="flex flex-col gap-4" @submit.prevent="save({ tmdb_api_key: key.trim() })">
      <h3 class="font-semibold">Movies (TMDB)</h3>
      <p class="text-muted-foreground">
        <template v-if="settings?.tmdb_api_key_set">A key is saved. Paste a new one to replace it.</template>
        <template v-else>Movie posters need a free TMDB key. <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener" class="text-primary underline underline-offset-4">Get one from TMDB</a>, then paste it here.</template>
      </p>
      <div class="flex gap-3">
        <Input v-model="key" aria-label="TMDB API key" :placeholder="settings?.tmdb_api_key_set ? 'Saved key (hidden)' : 'Paste your key'" autocomplete="off" spellcheck="false" class="h-11" />
        <Button type="submit" class="h-11" :disabled="!key.trim()">Save key</Button>
      </div>
      <Button v-if="settings?.tmdb_api_key_set" type="button" variant="ghost" class="self-start text-danger hover:text-danger" @click="save({ tmdb_api_key: '' })">Remove key</Button>
      <p class="text-sm text-muted-foreground">The key also brings age ratings for movies and shows. Kids profiles only see rated titles, so without a key they see no movies or shows unless you rate them by hand.</p>
    </form>
    <form v-if="advanced" class="mt-10 flex flex-col gap-3 border-t pt-10" @submit.prevent="save({ language })">
      <Label for="metadata-language">Language for movie info</Label>
      <div class="flex gap-3"><Input id="metadata-language" v-model="language" required pattern="[a-z]{2}(-[A-Z]{2})?" title="Like en or en-US" class="h-11 w-40" /><Button type="submit" variant="secondary" class="h-11">Save</Button></div>
    </form>
    <p v-if="error" class="mt-4 text-sm text-danger" role="alert">{{ error }}</p>
  </SettingsLayout>
</template>
