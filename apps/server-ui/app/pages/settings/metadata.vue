<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

useHead({ title: 'Posters and info · Lithium' })
const api = useApi()
const settings = ref<Schemas['MetadataSettings'] | null>(null)
const key = ref('')
const extra = reactive({ tvdb_api_key: '', tvdb_pin: '', omdb_api_key: '' })
const language = ref('en-US')
const error = ref('')
const advanced = useAdvanced()

onMounted(async () => {
  settings.value = await unwrap(api.GET('/api/v1/settings/metadata'))
  language.value = settings.value.language
})

async function save(body: Schemas['UpdateMetadataSettings']) {
  error.value = ''
  try {
    settings.value = await unwrap(api.PUT('/api/v1/settings/metadata', { body }))
    key.value = ''
    Object.assign(extra, { tvdb_api_key: '', tvdb_pin: '', omdb_api_key: '' })
    const added = Object.values(body).some((v) => typeof v === 'string' && v && v !== body.language)
    toast.success(added ? 'Saved. Lithium is fetching the new info now.' : 'Saved.')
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
    <section aria-labelledby="extra-sources" class="mt-10 flex flex-col gap-8 border-t pt-10">
      <div>
        <h3 id="extra-sources" class="font-semibold">Extra sources <span class="font-normal text-muted-foreground">(optional)</span></h3>
        <p class="mt-2 text-muted-foreground">Each adds more info to your movies and shows. Keys stay on this server and are never shown again.</p>
      </div>
      <form class="flex flex-col gap-3" @submit.prevent="save({ omdb_api_key: extra.omdb_api_key.trim() })">
        <Label for="omdb-key">OMDb: IMDb, Rotten Tomatoes and Metacritic scores</Label>
        <p class="text-sm text-muted-foreground">
          <template v-if="settings?.omdb_api_key_set">A key is saved.</template>
          <template v-else><a href="https://www.omdbapi.com/apikey.aspx" target="_blank" rel="noopener" class="text-primary underline underline-offset-4">Get a key from OMDb</a>. The free key allows 1,000 titles a day; Lithium waits a day when it runs out.</template>
        </p>
        <div class="flex gap-3">
          <Input id="omdb-key" v-model="extra.omdb_api_key" :placeholder="settings?.omdb_api_key_set ? 'Saved key (hidden)' : 'Paste your key'" autocomplete="off" spellcheck="false" class="h-11" />
          <Button type="submit" variant="secondary" class="h-11" :disabled="!extra.omdb_api_key.trim()">Save</Button>
        </div>
        <Button v-if="settings?.omdb_api_key_set" type="button" variant="ghost" class="self-start text-danger hover:text-danger" @click="save({ omdb_api_key: '' })">Remove key</Button>
      </form>
      <form class="flex flex-col gap-3" @submit.prevent="save({ tvdb_api_key: extra.tvdb_api_key.trim() || undefined, tvdb_pin: extra.tvdb_pin.trim() || undefined })">
        <Label for="tvdb-key">TheTVDB: cast and age ratings for shows</Label>
        <p class="text-sm text-muted-foreground">
          <template v-if="settings?.tvdb_api_key_set">A key is saved{{ settings.tvdb_pin_set ? ', with your PIN' : '' }}.</template>
          <template v-else>Needs a <a href="https://thetvdb.com/api-information" target="_blank" rel="noopener" class="text-primary underline underline-offset-4">TVDB API key</a> and, for most keys, your TVDB subscriber PIN. TVDB has no audience scores.</template>
        </p>
        <div class="flex flex-wrap gap-3">
          <Input id="tvdb-key" v-model="extra.tvdb_api_key" :placeholder="settings?.tvdb_api_key_set ? 'Saved key (hidden)' : 'API key'" autocomplete="off" spellcheck="false" class="h-11 min-w-0 flex-1" />
          <Input v-model="extra.tvdb_pin" aria-label="TVDB subscriber PIN" :placeholder="settings?.tvdb_pin_set ? 'Saved PIN (hidden)' : 'PIN'" autocomplete="off" spellcheck="false" class="h-11 w-36" />
          <Button type="submit" variant="secondary" class="h-11" :disabled="!extra.tvdb_api_key.trim() && !extra.tvdb_pin.trim()">Save</Button>
        </div>
        <Button v-if="settings?.tvdb_api_key_set" type="button" variant="ghost" class="self-start text-danger hover:text-danger" @click="save({ tvdb_api_key: '', tvdb_pin: '' })">Remove key and PIN</Button>
      </form>
    </section>
    <form v-if="advanced" class="mt-10 flex flex-col gap-3 border-t pt-10" @submit.prevent="save({ language })">
      <Label for="metadata-language">Language for movie info</Label>
      <div class="flex gap-3"><Input id="metadata-language" v-model="language" required pattern="[a-z]{2}(-[A-Z]{2})?" title="Like en or en-US" class="h-11 w-40" /><Button type="submit" variant="secondary" class="h-11">Save</Button></div>
    </form>
    <p v-if="error" class="mt-4 text-sm text-danger" role="alert">{{ error }}</p>
  </SettingsLayout>
</template>
