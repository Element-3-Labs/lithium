<script setup lang="ts">
import type { Schemas } from '@lithium/api-client'
import { toast } from 'vue-sonner'

useHead({ title: 'Download settings · Lithium' })
const api = useApi()
const advanced = useAdvanced()
const form = reactive({ folder: '', port: 6881, interface: '', seed_ratio: 1, seed_minutes: 0, movie_template: '', episode_template: '' })
const error = ref('')

onMounted(async () => {
  const s: Schemas['DownloadSettings'] = await unwrap(api.GET('/api/v1/settings/downloads'))
  Object.assign(form, { ...s, interface: s.interface ?? '' })
})

async function save() {
  error.value = ''
  try {
    await unwrap(api.PUT('/api/v1/settings/downloads', { body: { ...form } }))
    toast.success('Saved. The torrent client restarted with these settings.')
  } catch (e) {
    error.value = (e as Error).message
  }
}
</script>

<template>
  <SettingsLayout title="Downloads" description="Where the built-in torrent client saves files, and how long it keeps sharing them.">
    <form class="flex flex-col gap-6" @submit.prevent="save">
      <div class="flex flex-col gap-2">
        <Label for="downloads-folder">Downloads folder</Label>
        <Input id="downloads-folder" v-model="form.folder" required spellcheck="false" class="h-11 font-mono text-sm" />
        <p class="text-sm text-muted-foreground">A full path on the server. Finished downloads are imported into your libraries from here.</p>
      </div>
      <fieldset class="flex flex-col gap-3">
        <legend class="mb-2 text-sm font-medium">Keep sharing after a download finishes</legend>
        <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
          <label class="flex items-center gap-2">Until shared <Input v-model.number="form.seed_ratio" type="number" min="0" max="100" step="0.1" class="h-10 w-24" aria-label="Share ratio" /> times its size</label>
          <label class="flex items-center gap-2">or for <Input v-model.number="form.seed_minutes" type="number" min="0" class="h-10 w-24" aria-label="Minutes" /> minutes</label>
        </div>
        <p class="text-sm text-muted-foreground">0 means no limit. Private trackers often expect you to keep sharing.</p>
      </fieldset>
      <template v-if="advanced">
        <div class="flex flex-col gap-2">
          <Label for="downloads-port">Listening port</Label>
          <Input id="downloads-port" v-model.number="form.port" type="number" min="1024" max="65535" class="h-11 w-32" />
        </div>
        <fieldset class="flex flex-col gap-4">
          <legend class="mb-2 text-sm font-medium">File names, in libraries that rename downloads</legend>
          <div class="flex flex-col gap-2">
            <Label for="movie-template">Movies</Label>
            <Input id="movie-template" v-model="form.movie_template" spellcheck="false" class="h-11 font-mono text-sm" />
            <p class="text-sm text-muted-foreground">{title} {year} {quality}</p>
          </div>
          <div class="flex flex-col gap-2">
            <Label for="episode-template">Episodes</Label>
            <Input id="episode-template" v-model="form.episode_template" spellcheck="false" class="h-11 font-mono text-sm" />
            <p class="text-sm text-muted-foreground">{show} {season} {episode} {episode_title} {quality}. Clear a field to go back to the default.</p>
          </div>
        </fieldset>
        <div class="flex flex-col gap-2">
          <Label for="downloads-interface">Only download through this network interface</Label>
          <Input id="downloads-interface" v-model="form.interface" placeholder="utun4, wg0…" spellcheck="false" class="h-11 w-48" />
          <p class="text-sm text-muted-foreground">For a VPN. If the interface disappears, downloads stop instead of using your regular connection.</p>
        </div>
      </template>
      <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
      <Button type="submit" class="self-start">Save</Button>
    </form>
  </SettingsLayout>
</template>
